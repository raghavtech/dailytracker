package com.dailytracker.storage;

import org.springframework.core.io.Resource;
import org.springframework.core.io.UrlResource;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.MalformedURLException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.UUID;

/**
 * Stores uploaded binaries on the local filesystem under a caller-supplied
 * base directory, keeping a unique on-disk name so originals never collide.
 */
@Service
public class StorageService {

    /** Persists the upload and returns the generated on-disk filename. */
    public String store(String baseDir, MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw new IllegalArgumentException("Cannot store an empty file");
        }
        Path base = ensureDir(baseDir);
        String original = StringUtils.cleanPath(
                file.getOriginalFilename() == null ? "file" : file.getOriginalFilename());
        String extension = StringUtils.getFilenameExtension(original);
        String storedName = UUID.randomUUID() + (extension != null ? "." + extension : "");
        try {
            Path target = base.resolve(storedName).normalize();
            if (!target.startsWith(base)) {
                throw new IllegalArgumentException("Resolved path escapes storage directory");
            }
            // transferTo moves Tomcat's spooled temp file when it can (same volume), so a
            // multi-GB upload isn't copied a second time and doesn't need twice the disk space.
            file.transferTo(target);
            return storedName;
        } catch (IOException e) {
            throw new UncheckedIOException("Failed to store file " + original, e);
        }
    }

    /** Loads a stored file as a readable resource. */
    public Resource load(String baseDir, String storedName) {
        try {
            Path file = Paths.get(baseDir).resolve(storedName).normalize();
            Resource resource = new UrlResource(file.toUri());
            if (!resource.exists() || !resource.isReadable()) {
                throw new IllegalStateException("File not readable: " + storedName);
            }
            return resource;
        } catch (MalformedURLException e) {
            throw new IllegalStateException("Invalid file path: " + storedName, e);
        }
    }

    /** Deletes a stored file if it exists. */
    public void delete(String baseDir, String storedName) {
        try {
            Path file = Paths.get(baseDir).resolve(storedName).normalize();
            Files.deleteIfExists(file);
        } catch (IOException e) {
            throw new UncheckedIOException("Failed to delete file " + storedName, e);
        }
    }

    private Path ensureDir(String baseDir) {
        Path base = Paths.get(baseDir).toAbsolutePath().normalize();
        try {
            Files.createDirectories(base);
            return base;
        } catch (IOException e) {
            throw new UncheckedIOException("Could not create storage directory " + baseDir, e);
        }
    }
}
