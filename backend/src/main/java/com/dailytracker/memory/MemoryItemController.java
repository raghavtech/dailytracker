package com.dailytracker.memory;

import com.dailytracker.common.Ownership;
import com.dailytracker.user.User;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/memories")
public class MemoryItemController {

    private final MemoryItemRepository repository;

    public MemoryItemController(MemoryItemRepository repository) {
        this.repository = repository;
    }

    @GetMapping
    public List<MemoryItem> list(@AuthenticationPrincipal User me) {
        return repository.findByOwnerOrderByPinnedDescUpdatedAtDesc(me);
    }

    @GetMapping("/{id}")
    public MemoryItem get(@AuthenticationPrincipal User me, @PathVariable Long id) {
        return Ownership.requireOwned(repository.findById(id), me, "MemoryItem", id);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public MemoryItem create(@AuthenticationPrincipal User me, @Valid @RequestBody MemoryItem item) {
        item.setId(null);
        item.setOwner(me);
        return repository.save(item);
    }

    @PutMapping("/{id}")
    public MemoryItem update(@AuthenticationPrincipal User me, @PathVariable Long id,
                             @Valid @RequestBody MemoryItem input) {
        MemoryItem existing = Ownership.requireOwned(repository.findById(id), me, "MemoryItem", id);
        existing.setTitle(input.getTitle());
        existing.setContent(input.getContent());
        existing.setTags(input.getTags());
        existing.setPinned(input.isPinned());
        return repository.save(existing);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@AuthenticationPrincipal User me, @PathVariable Long id) {
        MemoryItem existing = Ownership.requireOwned(repository.findById(id), me, "MemoryItem", id);
        repository.delete(existing);
        return ResponseEntity.noContent().build();
    }
}
