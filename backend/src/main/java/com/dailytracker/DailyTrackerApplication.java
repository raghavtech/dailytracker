package com.dailytracker;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;

@SpringBootApplication
public class DailyTrackerApplication {

    public static void main(String[] args) {
        ensureDataDirectories();
        SpringApplication.run(DailyTrackerApplication.class, args);
    }

    /**
     * SQLite will not create the directory that holds its database file, so we
     * create the data directories (honouring any env overrides) before boot.
     */
    private static void ensureDataDirectories() {
        String dbPath = getEnvOrDefault("DT_DB_PATH", "./data/dailytracker.db");
        String filesPath = getEnvOrDefault("DT_FILES_PATH", "./data/files");
        String picturesPath = getEnvOrDefault("DT_PICTURES_PATH", "./data/pictures");
        String avatarsPath = getEnvOrDefault("DT_AVATARS_PATH", "./data/avatars");
        String videosPath = getEnvOrDefault("DT_VIDEOS_PATH", "./data/videos");
        try {
            Path dbParent = Paths.get(dbPath).toAbsolutePath().getParent();
            if (dbParent != null) {
                Files.createDirectories(dbParent);
            }
            Files.createDirectories(Paths.get(filesPath));
            Files.createDirectories(Paths.get(picturesPath));
            Files.createDirectories(Paths.get(avatarsPath));
            Files.createDirectories(Paths.get(videosPath));
        } catch (IOException e) {
            throw new UncheckedIOException("Could not create data directories", e);
        }
    }

    private static String getEnvOrDefault(String key, String fallback) {
        String value = System.getenv(key);
        return (value == null || value.isBlank()) ? fallback : value;
    }
}
