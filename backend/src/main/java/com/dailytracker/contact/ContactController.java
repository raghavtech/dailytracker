package com.dailytracker.contact;

import com.dailytracker.common.Ownership;
import com.dailytracker.user.User;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/contacts")
public class ContactController {

    private final ContactRepository repository;

    public ContactController(ContactRepository repository) {
        this.repository = repository;
    }

    @GetMapping
    public List<Contact> list(@AuthenticationPrincipal User me) {
        return repository.findByOwnerOrderByNameAsc(me);
    }

    @GetMapping("/{id}")
    public Contact get(@AuthenticationPrincipal User me, @PathVariable Long id) {
        return Ownership.requireOwned(repository.findById(id), me, "Contact", id);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public Contact create(@AuthenticationPrincipal User me, @Valid @RequestBody Contact contact) {
        contact.setId(null);
        contact.setOwner(me);
        return repository.save(contact);
    }

    @PutMapping("/{id}")
    public Contact update(@AuthenticationPrincipal User me, @PathVariable Long id,
                          @Valid @RequestBody Contact input) {
        Contact existing = Ownership.requireOwned(repository.findById(id), me, "Contact", id);
        existing.setName(input.getName());
        existing.setEmail(input.getEmail());
        existing.setPhone(input.getPhone());
        existing.setCompany(input.getCompany());
        existing.setRole(input.getRole());
        existing.setRelationship(input.getRelationship());
        existing.setTags(input.getTags());
        existing.setNotes(input.getNotes());
        return repository.save(existing);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@AuthenticationPrincipal User me, @PathVariable Long id) {
        Contact existing = Ownership.requireOwned(repository.findById(id), me, "Contact", id);
        repository.delete(existing);
        return ResponseEntity.noContent().build();
    }
}
