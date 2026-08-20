package com.dailytracker.admin;

import com.dailytracker.admin.AdminDtos.DiskUsage;
import com.dailytracker.file.StoredFile;
import com.dailytracker.file.StoredFileRepository;
import com.dailytracker.picture.Picture;
import com.dailytracker.picture.PictureRepository;
import com.dailytracker.storage.StorageService;
import com.dailytracker.user.User;
import com.dailytracker.video.Video;
import com.dailytracker.video.VideoRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Disk accounting and bulk cleanup behind the admin screen. Sizes come from the
 * {@code size} column each upload records, so a total here is what that user's
 * uploads occupy on disk.
 */
@Service
public class AdminUserService {

    private static final Logger log = LoggerFactory.getLogger(AdminUserService.class);

    /** Which pile of uploads a purge targets. */
    public enum Scope { FILES, PICTURES, VIDEOS, ALL }

    private final StoredFileRepository files;
    private final PictureRepository pictures;
    private final VideoRepository videos;
    private final StorageService storage;
    private final String fileDir;
    private final String pictureDir;
    private final String videoDir;

    public AdminUserService(StoredFileRepository files, PictureRepository pictures,
                            VideoRepository videos, StorageService storage,
                            @Value("${dailytracker.storage.files}") String fileDir,
                            @Value("${dailytracker.storage.pictures}") String pictureDir,
                            @Value("${dailytracker.storage.videos}") String videoDir) {
        this.files = files;
        this.pictures = pictures;
        this.videos = videos;
        this.storage = storage;
        this.fileDir = fileDir;
        this.pictureDir = pictureDir;
        this.videoDir = videoDir;
    }

    // ----- usage -----

    /**
     * Disk usage for every user in one pass — three grouped queries rather than
     * three queries per user.
     */
    public Map<Long, DiskUsage> usageByUser() {
        Map<Long, long[]> totals = new HashMap<>();
        // Slots: 0 file bytes, 1 picture bytes, 2 video bytes, 3 file count, 4 picture count, 5 video count.
        accumulate(totals, files.sumSizeByOwner(), 0);
        accumulate(totals, pictures.sumSizeByOwner(), 1);
        accumulate(totals, videos.sumSizeByOwner(), 2);
        accumulate(totals, files.countByOwnerGrouped(), 3);
        accumulate(totals, pictures.countByOwnerGrouped(), 4);
        accumulate(totals, videos.countByOwnerGrouped(), 5);

        Map<Long, DiskUsage> usage = new HashMap<>();
        totals.forEach((ownerId, t) -> usage.put(ownerId, toUsage(t)));
        return usage;
    }

    public DiskUsage usageFor(User owner) {
        return usageByUser().getOrDefault(owner.getId(), toUsage(new long[6]));
    }

    private static void accumulate(Map<Long, long[]> totals, List<Object[]> rows, int slot) {
        for (Object[] row : rows) {
            if (row[0] == null) {
                continue;
            }
            Long ownerId = ((Number) row[0]).longValue();
            long value = row[1] == null ? 0L : ((Number) row[1]).longValue();
            totals.computeIfAbsent(ownerId, k -> new long[6])[slot] = value;
        }
    }

    private static DiskUsage toUsage(long[] t) {
        return new DiskUsage(t[0], t[1], t[2], t[0] + t[1] + t[2], t[3], t[4], t[5]);
    }

    // ----- purge -----

    /**
     * Deletes the user's uploads in the given scope, both the database rows and
     * the bytes on disk. Picture/video folders are kept — they simply end up empty.
     *
     * @return the number of items removed and the bytes they occupied
     */
    @Transactional
    public long[] purge(User owner, Scope scope) {
        long items = 0;
        long bytes = 0;
        if (scope == Scope.FILES || scope == Scope.ALL) {
            long[] r = purgeFiles(owner);
            items += r[0];
            bytes += r[1];
        }
        if (scope == Scope.PICTURES || scope == Scope.ALL) {
            long[] r = purgePictures(owner);
            items += r[0];
            bytes += r[1];
        }
        if (scope == Scope.VIDEOS || scope == Scope.ALL) {
            long[] r = purgeVideos(owner);
            items += r[0];
            bytes += r[1];
        }
        log.info("Admin purge of {} for '{}': {} items, {} bytes", scope, owner.getUsername(), items, bytes);
        return new long[]{items, bytes};
    }

    private long[] purgeFiles(User owner) {
        List<StoredFile> rows = files.findByOwner(owner);
        long bytes = 0;
        for (StoredFile row : rows) {
            bytes += row.getSize();
            deleteQuietly(fileDir, row.getStoredName());
        }
        files.deleteAll(rows);
        return new long[]{rows.size(), bytes};
    }

    private long[] purgePictures(User owner) {
        List<Picture> rows = pictures.findByOwner(owner);
        long bytes = 0;
        for (Picture row : rows) {
            bytes += row.getSize();
            deleteQuietly(pictureDir, row.getStoredName());
        }
        pictures.deleteAll(rows);
        return new long[]{rows.size(), bytes};
    }

    private long[] purgeVideos(User owner) {
        List<Video> rows = videos.findByOwner(owner);
        long bytes = 0;
        for (Video row : rows) {
            bytes += row.getSize();
            deleteQuietly(videoDir, row.getStoredName());
            // The H.264 copy can be as large as the original — free it too.
            deleteQuietly(videoDir, row.getTranscodedName());
        }
        videos.deleteAll(rows);
        return new long[]{rows.size(), bytes};
    }

    /** A missing or unreadable file must not abort the rest of the purge. */
    private void deleteQuietly(String dir, String storedName) {
        if (storedName == null) {
            return;
        }
        try {
            storage.delete(dir, storedName);
        } catch (RuntimeException e) {
            log.warn("Could not delete {}/{}: {}", dir, storedName, e.getMessage());
        }
    }
}
