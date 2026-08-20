package com.dailytracker.file;

import com.dailytracker.common.Ownership;
import com.dailytracker.storage.StorageService;
import com.dailytracker.user.User;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.util.List;

@RestController
@RequestMapping("/api/files")
public class StoredFileController {

    private final StoredFileRepository repository;
    private final StorageService storage;
    private final String baseDir;

    public StoredFileController(StoredFileRepository repository,
                                StorageService storage,
                                @Value("${dailytracker.storage.files}") String baseDir) {
        this.repository = repository;
        this.storage = storage;
        this.baseDir = baseDir;
    }

    @GetMapping
    public List<StoredFile> list(@AuthenticationPrincipal User me) {
        return repository.findByOwnerOrderByCreatedAtDesc(me);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public StoredFile upload(@AuthenticationPrincipal User me,
                             @RequestParam("file") MultipartFile file,
                             @RequestParam(required = false) String description,
                             @RequestParam(required = false) String tags) {
        String storedName = storage.store(baseDir, file);
        StoredFile record = new StoredFile();
        record.setOwner(me);
        record.setStoredName(storedName);
        record.setOriginalName(file.getOriginalFilename());
        record.setContentType(file.getContentType());
        record.setSize(file.getSize());
        record.setDescription(description);
        record.setTags(tags);
        return repository.save(record);
    }

    @GetMapping("/{id}/download")
    public ResponseEntity<Resource> download(@AuthenticationPrincipal User me, @PathVariable Long id) {
        StoredFile record = Ownership.requireOwned(repository.findById(id), me, "StoredFile", id);
        Resource resource = storage.load(baseDir, record.getStoredName());
        String contentType = record.getContentType() != null
                ? record.getContentType() : MediaType.APPLICATION_OCTET_STREAM_VALUE;
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(contentType))
                .header(HttpHeaders.CONTENT_DISPOSITION,
                        "attachment; filename=\"" + record.getOriginalName() + "\"")
                .body(resource);
    }

    @PutMapping("/{id}")
    public StoredFile updateMetadata(@AuthenticationPrincipal User me, @PathVariable Long id,
                                     @RequestBody StoredFile input) {
        StoredFile existing = Ownership.requireOwned(repository.findById(id), me, "StoredFile", id);
        existing.setDescription(input.getDescription());
        existing.setTags(input.getTags());
        return repository.save(existing);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@AuthenticationPrincipal User me, @PathVariable Long id) {
        StoredFile record = Ownership.requireOwned(repository.findById(id), me, "StoredFile", id);
        storage.delete(baseDir, record.getStoredName());
        repository.delete(record);
        return ResponseEntity.noContent().build();
    }
}
