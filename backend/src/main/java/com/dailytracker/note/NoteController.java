package com.dailytracker.note;

import com.dailytracker.common.Ownership;
import com.dailytracker.user.User;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/notes")
public class NoteController {

    private final NoteRepository repository;

    public NoteController(NoteRepository repository) {
        this.repository = repository;
    }

    @GetMapping
    public List<Note> list(@AuthenticationPrincipal User me) {
        return repository.findByOwnerOrderByUpdatedAtDesc(me);
    }

    @GetMapping("/{id}")
    public Note get(@AuthenticationPrincipal User me, @PathVariable Long id) {
        return Ownership.requireOwned(repository.findById(id), me, "Note", id);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public Note create(@AuthenticationPrincipal User me, @Valid @RequestBody Note note) {
        note.setId(null);
        note.setOwner(me);
        return repository.save(note);
    }

    @PutMapping("/{id}")
    public Note update(@AuthenticationPrincipal User me, @PathVariable Long id,
                       @Valid @RequestBody Note input) {
        Note existing = Ownership.requireOwned(repository.findById(id), me, "Note", id);
        existing.setTitle(input.getTitle());
        existing.setContent(input.getContent());
        existing.setTags(input.getTags());
        return repository.save(existing);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@AuthenticationPrincipal User me, @PathVariable Long id) {
        Note existing = Ownership.requireOwned(repository.findById(id), me, "Note", id);
        repository.delete(existing);
        return ResponseEntity.noContent().build();
    }
}
