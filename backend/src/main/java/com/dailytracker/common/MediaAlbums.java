package com.dailytracker.common;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Derives an album name from a folder-upload path such as
 * {@code Trip2022/Beach/IMG_1.jpg}. Shared by Pictures and Videos auto-organize.
 * Uses the first sub-folder under the picked root, normalizes {@code YYYYMM} to
 * {@code YYYY-MM}, skips camera-dump folders, and routes loose/generic files to "Unsorted".
 */
public final class MediaAlbums {

    public static final String UNSORTED = "Unsorted";
    private static final Pattern MONTH = Pattern.compile("(\\d{4})(\\d{2})_*");
    private static final Pattern CAMERA_DUMP = Pattern.compile("\\d{3}[A-Z0-9]{3,6}|\\d+");
    private static final Set<String> GENERIC = Set.of(
            "new folder", "dcim", "camera roll", "screenshots", "untitled", "misc", "sample pictures");

    private MediaAlbums() {
    }

    public static String albumFor(String originalName) {
        if (originalName == null || originalName.isBlank()) {
            return UNSORTED;
        }
        String[] parts = originalName.replace('\\', '/').split("/");
        List<String> dir = new ArrayList<>();
        for (int i = 0; i < parts.length - 1; i++) {
            if (!parts[i].isBlank()) dir.add(parts[i]);
        }
        if (dir.isEmpty()) {
            return UNSORTED;
        }
        // Prefer the first sub-folder under the picked root; fall back to the root.
        String seg = dir.size() >= 2 ? dir.get(1) : dir.get(0);
        if (dir.size() >= 2 && CAMERA_DUMP.matcher(seg).matches()) {
            seg = dir.get(0);
        }
        Matcher m = MONTH.matcher(seg);
        if (m.matches()) {
            return m.group(1) + "-" + m.group(2);
        }
        if (GENERIC.contains(seg.toLowerCase())) {
            return UNSORTED;
        }
        return seg;
    }
}
