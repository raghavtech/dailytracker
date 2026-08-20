package com.dailytracker.video;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

/**
 * Wraps ffmpeg/ffprobe to detect browser-incompatible videos and convert them to
 * H.264/AAC MP4 (with faststart so they stream and seek well).
 */
@Service
public class TranscodeService {

    private final String ffmpeg;
    private final String ffprobe;
    private final String videoDir;

    public TranscodeService(@Value("${dailytracker.ffmpeg.path}") String ffmpeg,
                            @Value("${dailytracker.ffprobe.path}") String ffprobe,
                            @Value("${dailytracker.storage.videos}") String videoDir) {
        this.ffmpeg = ffmpeg;
        this.ffprobe = ffprobe;
        this.videoDir = videoDir;
    }

    /** True if the file is already a browser-playable H.264 MP4 (no conversion needed). */
    public boolean isBrowserCompatible(String storedName, String originalName) {
        String name = originalName == null ? "" : originalName.toLowerCase();
        boolean mp4Container = name.endsWith(".mp4") || name.endsWith(".m4v");
        if (!mp4Container) {
            return false; // AVI, FLV, MOV, MKV, … always need conversion for the browser
        }
        try {
            return "h264".equalsIgnoreCase(videoCodec(pathOf(storedName)));
        } catch (Exception e) {
            // If ffprobe fails, trust the .mp4 extension rather than needlessly transcoding.
            return true;
        }
    }

    private String videoCodec(Path file) throws IOException, InterruptedException {
        Process p = new ProcessBuilder(ffprobe, "-v", "error",
                "-select_streams", "v:0", "-show_entries", "stream=codec_name",
                "-of", "default=nokey=1:noprint_wrappers=1", file.toString())
                .redirectErrorStream(true).start();
        String out;
        try (BufferedReader r = new BufferedReader(new InputStreamReader(p.getInputStream(), StandardCharsets.UTF_8))) {
            out = r.readLine();
        }
        p.waitFor(30, TimeUnit.SECONDS);
        return out == null ? "" : out.trim();
    }

    /**
     * Transcodes the given stored video to a new H.264 MP4 and returns its stored
     * filename. Throws if ffmpeg fails.
     */
    public String transcodeToMp4(String storedName) throws IOException, InterruptedException {
        Path input = pathOf(storedName);
        String outName = UUID.randomUUID() + ".mp4";
        Path output = pathOf(outName);
        Process p = new ProcessBuilder(ffmpeg, "-y", "-i", input.toString(),
                "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
                "-c:a", "aac", "-b:a", "160k",
                "-movflags", "+faststart",
                output.toString())
                .redirectErrorStream(true).start();
        // Drain output so the process doesn't block on a full pipe buffer.
        try (BufferedReader r = new BufferedReader(new InputStreamReader(p.getInputStream(), StandardCharsets.UTF_8))) {
            while (r.readLine() != null) {
                // discard ffmpeg progress logs
            }
        }
        boolean finished = p.waitFor(2, TimeUnit.HOURS);
        if (!finished) {
            p.destroyForcibly();
            throw new IOException("ffmpeg timed out for " + storedName);
        }
        if (p.exitValue() != 0 || !Files.exists(output) || Files.size(output) == 0) {
            Files.deleteIfExists(output);
            throw new IOException("ffmpeg failed (exit " + p.exitValue() + ") for " + storedName);
        }
        return outName;
    }

    private Path pathOf(String storedName) {
        return Path.of(videoDir, storedName);
    }
}
