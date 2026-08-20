package com.dailytracker.picture;

import com.dailytracker.common.Ownership;
import com.dailytracker.common.PageResponse;
import com.dailytracker.job.Job;
import com.dailytracker.job.JobDto;
import com.dailytracker.job.JobRegistry;
import com.dailytracker.storage.StorageService;
import com.dailytracker.user.User;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.Resource;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.util.ArrayList;
import java.util.List;

@RestController
@RequestMapping("/api/pictures")
public class PictureController {

    private final PictureRepository repository;
    private final PictureFolderRepository folders;
    private final StorageService storage;
    private final PictureJobService jobService;
    private final JobRegistry jobs;
    private final String baseDir;

    public PictureController(PictureRepository repository, PictureFolderRepository folders,
                             StorageService storage, PictureJobService jobService, JobRegistry jobs,
                             @Value("${dailytracker.storage.pictures}") String baseDir) {
        this.repository = repository;
        this.folders = folders;
        this.storage = storage;
        this.jobService = jobService;
        this.jobs = jobs;
        this.baseDir = baseDir;
    }

    /**
     * A page of pictures: all, a specific folder ({@code folderId}), or unfiled
     * ({@code unfiled=true}). Paged so large albums load quickly.
     */
    @GetMapping
    public PageResponse<Picture> list(@AuthenticationPrincipal User me,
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

    /** Folder-first landing data: photo counts only (no image bytes), so it loads instantly. */
    @GetMapping("/overview")
    public Overview overview(@AuthenticationPrincipal User me) {
        List<FolderCount> folderCounts = folders.findByOwnerOrderByNameAsc(me).stream()
                .map(f -> new FolderCount(f.getId(), f.getName(),
                        repository.countByOwnerAndFolderId(me, f.getId())))
                .toList();
        return new Overview(
                repository.countByOwner(me),
                repository.countByOwnerAndFolderIdIsNull(me),
                folderCounts);
    }

    /** Uploads one or many images in a single request, optionally into a folder. */
    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public List<Picture> upload(@AuthenticationPrincipal User me,
                                @RequestParam("files") MultipartFile[] files,
                                @RequestParam(required = false) Long folderId,
                                @RequestParam(required = false) String tags) {
        if (folderId != null) {
            requireOwnedFolder(me, folderId);
        }
        List<Picture> saved = new ArrayList<>();
        for (MultipartFile file : files) {
            if (file.isEmpty() || !isImage(file)) {
                continue; // ignore non-image files (e.g. videos mixed into the selection)
            }
            String storedName = storage.store(baseDir, file);
            Picture picture = new Picture();
            picture.setOwner(me);
            picture.setStoredName(storedName);
            picture.setOriginalName(file.getOriginalFilename());
            picture.setContentType(file.getContentType());
            picture.setSize(file.getSize());
            picture.setTags(tags);
            picture.setFolderId(folderId);
            saved.add(repository.save(picture));
        }
        return saved;
    }

    /** Streams the image inline so the SPA can render it directly. */
    @GetMapping("/{id}/raw")
    public ResponseEntity<Resource> raw(@AuthenticationPrincipal User me, @PathVariable Long id) {
        Picture picture = Ownership.requireOwned(repository.findById(id), me, "Picture", id);
        Resource resource = storage.load(baseDir, picture.getStoredName());
        String contentType = picture.getContentType() != null
                ? picture.getContentType() : MediaType.IMAGE_JPEG_VALUE;
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(contentType))
                .body(resource);
    }

    @PutMapping("/{id}")
    public Picture updateMetadata(@AuthenticationPrincipal User me, @PathVariable Long id,
                                  @RequestBody Picture input) {
        Picture existing = Ownership.requireOwned(repository.findById(id), me, "Picture", id);
        existing.setCaption(input.getCaption());
        existing.setTags(input.getTags());
        return repository.save(existing);
    }

    /** Moves one or more pictures into a folder (folderId null = unfile). */
    @PutMapping("/move")
    public List<Picture> move(@AuthenticationPrincipal User me, @RequestBody MoveRequest req) {
        if (req.folderId() != null) {
            requireOwnedFolder(me, req.folderId());
        }
        List<Picture> moved = new ArrayList<>();
        if (req.pictureIds() != null) {
            for (Long pid : req.pictureIds()) {
                Picture p = Ownership.requireOwned(repository.findById(pid), me, "Picture", pid);
                p.setFolderId(req.folderId());
                moved.add(repository.save(p));
            }
        }
        return moved;
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@AuthenticationPrincipal User me, @PathVariable Long id) {
        Picture picture = Ownership.requireOwned(repository.findById(id), me, "Picture", id);
        storage.delete(baseDir, picture.getStoredName());
        repository.delete(picture);
        return ResponseEntity.noContent().build();
    }

    /** Deletes several pictures at once (used by the grid's multi-select). */
    @PostMapping("/bulk-delete")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void bulkDelete(@AuthenticationPrincipal User me, @RequestBody BulkDeleteRequest req) {
        if (req.ids() == null) {
            return;
        }
        for (Long id : req.ids()) {
            Picture picture = Ownership.requireOwned(repository.findById(id), me, "Picture", id);
            storage.delete(baseDir, picture.getStoredName());
            repository.delete(picture);
        }
    }

    /**
     * Starts a background delete and returns a job to poll. The delete keeps running
     * server-side even if the client navigates away or closes the tab.
     */
    @PostMapping("/bulk-delete-async")
    public JobDto bulkDeleteAsync(@AuthenticationPrincipal User me, @RequestBody BulkDeleteRequest req) {
        List<Long> ids = req.ids() == null ? List.of() : req.ids();
        Job job = jobs.create(me.getId(), Job.Type.DELETE, ids.size());
        jobService.runDelete(me.getId(), ids, job.getId());
        return JobDto.of(job);
    }

    /**
     * Files every unfiled picture into albums derived from their original folder
     * paths (from a folder upload). Runs in the background; returns a job to poll.
     */
    @PostMapping("/organize")
    public JobDto organize(@AuthenticationPrincipal User me) {
        long unfiled = repository.countByOwnerAndFolderIdIsNull(me);
        Job job = jobs.create(me.getId(), Job.Type.ORGANIZE, (int) unfiled);
        jobService.runOrganize(me.getId(), job.getId());
        return JobDto.of(job);
    }

    /** True only for real image files — by content type, or by extension when the type is missing. */
    private static boolean isImage(MultipartFile file) {
        String ct = file.getContentType();
        if (ct != null && ct.toLowerCase().startsWith("image/")) {
            return true;
        }
        String name = file.getOriginalFilename();
        return name != null && name.toLowerCase()
                .matches(".*\\.(jpe?g|png|gif|webp|bmp|heic|heif|tiff?)$");
    }

    private void requireOwnedFolder(User me, Long folderId) {
        Ownership.requireOwned(folders.findById(folderId), me, "PictureFolder", folderId);
    }

    public record MoveRequest(List<Long> pictureIds, Long folderId) {
    }

    public record BulkDeleteRequest(List<Long> ids) {
    }

    public record FolderCount(Long id, String name, long count) {
    }

    public record Overview(long total, long unfiled, List<FolderCount> folders) {
    }
}
