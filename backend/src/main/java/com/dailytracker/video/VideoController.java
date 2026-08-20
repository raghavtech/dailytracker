package com.dailytracker.video;

import com.dailytracker.common.Ownership;
import com.dailytracker.common.PageResponse;
import com.dailytracker.job.Job;
import com.dailytracker.job.JobDto;
import com.dailytracker.job.JobRegistry;
import com.dailytracker.storage.StorageService;
import com.dailytracker.user.User;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.Resource;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpRange;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.util.StreamUtils;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;

@RestController
@RequestMapping("/api/videos")
public class VideoController {

    private final VideoRepository repository;
    private final VideoFolderRepository folders;
    private final StorageService storage;
    private final VideoJobService jobService;
    private final JobRegistry jobs;
    private final String baseDir;

    public VideoController(VideoRepository repository, VideoFolderRepository folders,
                           StorageService storage, VideoJobService jobService, JobRegistry jobs,
                           @Value("${dailytracker.storage.videos}") String baseDir) {
        this.repository = repository;
        this.folders = folders;
        this.storage = storage;
        this.jobService = jobService;
        this.jobs = jobs;
        this.baseDir = baseDir;
    }

    @GetMapping
    public PageResponse<Video> list(@AuthenticationPrincipal User me,
                                    @RequestParam(required = false) Long folderId,
                                    @RequestParam(required = false, defaultValue = "false") boolean unfiled,
                                    @RequestParam(defaultValue = "0") int page,
                                    @RequestParam(defaultValue = "10") int size) {
        Pageable pageable = PageRequest.of(Math.max(0, page), Math.min(Math.max(1, size), 100));
        if (folderId != null) {
            requireOwnedFolder(me, folderId);
            return PageResponse.of(repository.findByOwnerAndFolderIdOrderByCreatedAtDesc(me, folderId, pageable));
        }
        if (unfiled) {
            return PageResponse.of(repository.findByOwnerAndFolderIdIsNullOrderByCreatedAtDesc(me, pageable));
        }
        return PageResponse.of(repository.findByOwnerOrderByCreatedAtDesc(me, pageable));
    }

    @GetMapping("/overview")
    public Overview overview(@AuthenticationPrincipal User me) {
        List<FolderCount> folderCounts = folders.findByOwnerOrderByNameAsc(me).stream()
                .map(f -> new FolderCount(f.getId(), f.getName(),
                        repository.countByOwnerAndFolderId(me, f.getId())))
                .toList();
        long total = repository.countByOwner(me);
        long playable = repository.countByOwnerAndTranscodeState(me, Video.TranscodeState.NOT_NEEDED)
                + repository.countByOwnerAndTranscodeState(me, Video.TranscodeState.DONE);
        return new Overview(total, repository.countByOwnerAndFolderIdIsNull(me),
                Math.max(0, total - playable), folderCounts);
    }

    /** Converts browser-incompatible videos to H.264 MP4 in the background. Returns a job to poll. */
    @PostMapping("/transcode")
    public JobDto transcode(@AuthenticationPrincipal User me) {
        long total = repository.countByOwner(me);
        long playable = repository.countByOwnerAndTranscodeState(me, Video.TranscodeState.NOT_NEEDED)
                + repository.countByOwnerAndTranscodeState(me, Video.TranscodeState.DONE);
        Job job = jobs.create(me.getId(), Job.Type.TRANSCODE, (int) Math.max(0, total - playable));
        jobService.runTranscode(me.getId(), job.getId());
        return JobDto.of(job);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public List<Video> upload(@AuthenticationPrincipal User me,
                              @RequestParam("files") MultipartFile[] files,
                              @RequestParam(required = false) Long folderId,
                              @RequestParam(required = false) String tags) {
        if (folderId != null) {
            requireOwnedFolder(me, folderId);
        }
        List<Video> saved = new ArrayList<>();
        for (MultipartFile file : files) {
            if (file.isEmpty() || !isVideo(file)) {
                continue; // ignore non-video files (e.g. photos mixed into the selection)
            }
            String storedName = storage.store(baseDir, file);
            Video video = new Video();
            video.setOwner(me);
            video.setStoredName(storedName);
            video.setOriginalName(file.getOriginalFilename());
            video.setContentType(file.getContentType());
            video.setSize(file.getSize());
            video.setTags(tags);
            video.setFolderId(folderId);
            // Quick guess now; the transcode scan confirms with ffprobe and converts if needed.
            String lower = file.getOriginalFilename() == null ? "" : file.getOriginalFilename().toLowerCase();
            video.setTranscodeState(lower.endsWith(".mp4") || lower.endsWith(".m4v")
                    ? Video.TranscodeState.NOT_NEEDED : Video.TranscodeState.PENDING);
            saved.add(repository.save(video));
        }
        return saved;
    }

    /** Streams the video with full HTTP range support so the player can seek. */
    @GetMapping("/{id}/stream")
    public void stream(@AuthenticationPrincipal User me, @PathVariable Long id,
                       @RequestHeader HttpHeaders headers, HttpServletResponse response) throws IOException {
        Video video = Ownership.requireOwned(repository.findById(id), me, "Video", id);
        // Prefer the transcoded H.264 MP4 when available (browser-playable).
        boolean transcoded = video.getTranscodedName() != null;
        Resource resource = storage.load(baseDir, transcoded ? video.getTranscodedName() : video.getStoredName());
        long length = resource.contentLength();
        response.setHeader(HttpHeaders.ACCEPT_RANGES, "bytes");
        response.setContentType(transcoded ? "video/mp4"
                : (video.getContentType() != null ? video.getContentType() : "application/octet-stream"));

        List<HttpRange> ranges = headers.getRange();
        if (ranges.isEmpty()) {
            response.setStatus(HttpServletResponse.SC_OK);
            response.setContentLengthLong(length);
            try (InputStream in = resource.getInputStream()) {
                StreamUtils.copy(in, response.getOutputStream());
            }
            return;
        }
        // Serve exactly the requested range (open-ended ranges run to end of file).
        HttpRange range = ranges.get(0);
        long start = range.getRangeStart(length);
        long end = range.getRangeEnd(length);
        long count = end - start + 1;
        response.setStatus(HttpServletResponse.SC_PARTIAL_CONTENT);
        response.setHeader(HttpHeaders.CONTENT_RANGE, "bytes " + start + "-" + end + "/" + length);
        response.setContentLengthLong(count);
        try (InputStream in = resource.getInputStream()) {
            in.skipNBytes(start);
            copyExactly(in, response.getOutputStream(), count);
        }
    }

    private static void copyExactly(InputStream in, OutputStream out, long count) throws IOException {
        byte[] buffer = new byte[64 * 1024];
        long remaining = count;
        int read;
        while (remaining > 0 && (read = in.read(buffer, 0, (int) Math.min(buffer.length, remaining))) != -1) {
            out.write(buffer, 0, read);
            remaining -= read;
        }
        out.flush();
    }

    @PutMapping("/{id}")
    public Video updateMetadata(@AuthenticationPrincipal User me, @PathVariable Long id,
                                @RequestBody Video input) {
        Video existing = Ownership.requireOwned(repository.findById(id), me, "Video", id);
        existing.setCaption(input.getCaption());
        existing.setTags(input.getTags());
        return repository.save(existing);
    }

    @PutMapping("/move")
    public List<Video> move(@AuthenticationPrincipal User me, @RequestBody MoveRequest req) {
        if (req.folderId() != null) {
            requireOwnedFolder(me, req.folderId());
        }
        List<Video> moved = new ArrayList<>();
        if (req.videoIds() != null) {
            for (Long vid : req.videoIds()) {
                Video v = Ownership.requireOwned(repository.findById(vid), me, "Video", vid);
                v.setFolderId(req.folderId());
                moved.add(repository.save(v));
            }
        }
        return moved;
    }

    @PostMapping("/bulk-delete-async")
    public JobDto bulkDeleteAsync(@AuthenticationPrincipal User me, @RequestBody BulkDeleteRequest req) {
        List<Long> ids = req.ids() == null ? List.of() : req.ids();
        Job job = jobs.create(me.getId(), Job.Type.DELETE, ids.size());
        jobService.runDelete(me.getId(), ids, job.getId());
        return JobDto.of(job);
    }

    @PostMapping("/organize")
    public JobDto organize(@AuthenticationPrincipal User me) {
        long unfiled = repository.countByOwnerAndFolderIdIsNull(me);
        Job job = jobs.create(me.getId(), Job.Type.ORGANIZE, (int) unfiled);
        jobService.runOrganize(me.getId(), job.getId());
        return JobDto.of(job);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@AuthenticationPrincipal User me, @PathVariable Long id) {
        Video video = Ownership.requireOwned(repository.findById(id), me, "Video", id);
        storage.delete(baseDir, video.getStoredName());
        repository.delete(video);
        return ResponseEntity.noContent().build();
    }

    /** True only for real video files — by content type, or by extension when the type is missing. */
    private static boolean isVideo(MultipartFile file) {
        String ct = file.getContentType();
        if (ct != null && ct.toLowerCase().startsWith("video/")) {
            return true;
        }
        String name = file.getOriginalFilename();
        return name != null && name.toLowerCase()
                .matches(".*\\.(mp4|mov|m4v|avi|mkv|webm|wmv|flv|3gp|mpe?g|mts)$");
    }

    private void requireOwnedFolder(User me, Long folderId) {
        Ownership.requireOwned(folders.findById(folderId), me, "VideoFolder", folderId);
    }

    public record MoveRequest(List<Long> videoIds, Long folderId) {
    }

    public record BulkDeleteRequest(List<Long> ids) {
    }

    public record FolderCount(Long id, String name, long count) {
    }

    public record Overview(long total, long unfiled, long needsTranscode, List<FolderCount> folders) {
    }
}
