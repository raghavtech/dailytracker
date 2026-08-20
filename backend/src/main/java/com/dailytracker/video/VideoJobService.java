package com.dailytracker.video;

import com.dailytracker.common.MediaAlbums;
import com.dailytracker.job.Job;
import com.dailytracker.job.JobRegistry;
import com.dailytracker.storage.StorageService;
import com.dailytracker.user.User;
import com.dailytracker.user.UserRepository;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Service;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** Background delete/organize for videos, mirroring the picture job service. */
@Service
public class VideoJobService {

    private final VideoRepository videos;
    private final VideoFolderRepository folders;
    private final UserRepository users;
    private final StorageService storage;
    private final TranscodeService transcode;
    private final JobRegistry jobs;
    private final String baseDir;

    public VideoJobService(VideoRepository videos, VideoFolderRepository folders,
                           UserRepository users, StorageService storage, TranscodeService transcode,
                           JobRegistry jobs, @Value("${dailytracker.storage.videos}") String baseDir) {
        this.videos = videos;
        this.folders = folders;
        this.users = users;
        this.storage = storage;
        this.transcode = transcode;
        this.jobs = jobs;
        this.baseDir = baseDir;
    }

    /**
     * Scans the user's videos and converts any that a browser can't play (AVI, FLV,
     * non-H.264, …) into an H.264 MP4. One-time per file — already-playable videos are
     * marked and skipped. Runs in the background; resumable via job polling.
     */
    @Async("jobExecutor")
    public void runTranscode(Long ownerId, String jobId) {
        Job job = jobs.get(jobId);
        if (job == null) {
            return;
        }
        try {
            User owner = users.findById(ownerId).orElseThrow();
            List<Video> todo = videos.findByOwner(owner).stream()
                    .filter(v -> v.getTranscodedName() == null
                            && v.getTranscodeState() != Video.TranscodeState.NOT_NEEDED
                            && v.getTranscodeState() != Video.TranscodeState.DONE)
                    .toList();
            job.setTotal(todo.size());
            for (Video v : todo) {
                try {
                    if (transcode.isBrowserCompatible(v.getStoredName(), v.getOriginalName())) {
                        v.setTranscodeState(Video.TranscodeState.NOT_NEEDED);
                    } else {
                        String out = transcode.transcodeToMp4(v.getStoredName());
                        v.setTranscodedName(out);
                        v.setTranscodeState(Video.TranscodeState.DONE);
                    }
                } catch (Exception e) {
                    v.setTranscodeState(Video.TranscodeState.FAILED);
                }
                videos.save(v);
                job.incrementDone();
            }
            job.finish(Job.State.DONE, null);
        } catch (Exception e) {
            job.finish(Job.State.FAILED, e.getMessage());
        }
    }

    @Async("jobExecutor")
    public void runDelete(Long ownerId, List<Long> ids, String jobId) {
        Job job = jobs.get(jobId);
        if (job == null) {
            return;
        }
        try {
            User owner = users.findById(ownerId).orElseThrow();
            for (Long id : ids) {
                videos.findById(id)
                        .filter(v -> v.getOwner() != null && v.getOwner().getId().equals(owner.getId()))
                        .ifPresent(v -> {
                            storage.delete(baseDir, v.getStoredName());
                            videos.delete(v);
                        });
                job.incrementDone();
            }
            job.finish(Job.State.DONE, null);
        } catch (Exception e) {
            job.finish(Job.State.FAILED, e.getMessage());
        }
    }

    @Async("jobExecutor")
    public void runOrganize(Long ownerId, String jobId) {
        Job job = jobs.get(jobId);
        if (job == null) {
            return;
        }
        try {
            User owner = users.findById(ownerId).orElseThrow();
            List<Video> unfiled = videos.findByOwnerAndFolderIdIsNull(owner);
            job.setTotal(unfiled.size());
            Map<String, Long> nameToId = new HashMap<>();
            for (Video v : unfiled) {
                String name = MediaAlbums.albumFor(v.getOriginalName());
                Long fid = nameToId.get(name);
                if (fid == null) {
                    VideoFolder folder = folders.findByOwnerAndName(owner, name).orElseGet(() -> {
                        VideoFolder nf = new VideoFolder();
                        nf.setOwner(owner);
                        nf.setName(name);
                        return folders.save(nf);
                    });
                    fid = folder.getId();
                    nameToId.put(name, fid);
                }
                v.setFolderId(fid);
                videos.save(v);
                job.incrementDone();
            }
            job.finish(Job.State.DONE, null);
        } catch (Exception e) {
            job.finish(Job.State.FAILED, e.getMessage());
        }
    }
}
