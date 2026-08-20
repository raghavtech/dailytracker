package com.dailytracker.picture;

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

/**
 * Runs picture bulk operations on a background thread so they continue even if
 * the user navigates away or closes the tab. Progress is reported via {@link JobRegistry}.
 */
@Service
public class PictureJobService {

    private final PictureRepository pictures;
    private final PictureFolderRepository folders;
    private final UserRepository users;
    private final StorageService storage;
    private final JobRegistry jobs;
    private final String baseDir;

    public PictureJobService(PictureRepository pictures, PictureFolderRepository folders,
                             UserRepository users, StorageService storage,
                             JobRegistry jobs, @Value("${dailytracker.storage.pictures}") String baseDir) {
        this.pictures = pictures;
        this.folders = folders;
        this.users = users;
        this.storage = storage;
        this.jobs = jobs;
        this.baseDir = baseDir;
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
                pictures.findById(id)
                        .filter(p -> p.getOwner() != null && p.getOwner().getId().equals(owner.getId()))
                        .ifPresent(p -> {
                            storage.delete(baseDir, p.getStoredName());
                            pictures.delete(p);
                        });
                job.incrementDone();
            }
            job.finish(Job.State.DONE, null);
        } catch (Exception e) {
            job.finish(Job.State.FAILED, e.getMessage());
        }
    }

    /**
     * Files every unfiled picture into an album derived from its original folder
     * path (embedded in the original filename by a folder upload). Idempotent —
     * only touches unfiled photos, so it won't disturb manual organization.
     */
    @Async("jobExecutor")
    public void runOrganize(Long ownerId, String jobId) {
        Job job = jobs.get(jobId);
        if (job == null) {
            return;
        }
        try {
            User owner = users.findById(ownerId).orElseThrow();
            List<Picture> unfiled = pictures.findByOwnerAndFolderIdIsNull(owner);
            job.setTotal(unfiled.size());
            Map<String, Long> nameToId = new HashMap<>();
            for (Picture p : unfiled) {
                String name = MediaAlbums.albumFor(p.getOriginalName());
                Long fid = nameToId.get(name);
                if (fid == null) {
                    PictureFolder folder = folders.findByOwnerAndName(owner, name).orElseGet(() -> {
                        PictureFolder nf = new PictureFolder();
                        nf.setOwner(owner);
                        nf.setName(name);
                        return folders.save(nf);
                    });
                    fid = folder.getId();
                    nameToId.put(name, fid);
                }
                p.setFolderId(fid);
                pictures.save(p);
                job.incrementDone();
            }
            job.finish(Job.State.DONE, null);
        } catch (Exception e) {
            job.finish(Job.State.FAILED, e.getMessage());
        }
    }
}
