package com.dailytracker.quote;

import com.dailytracker.common.Ownership;
import com.dailytracker.user.User;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/quotes")
public class QuoteController {

    private final QuoteRepository repository;

    public QuoteController(QuoteRepository repository) {
        this.repository = repository;
    }

    @GetMapping
    public List<Quote> list(@AuthenticationPrincipal User me,
                            @RequestParam(required = false, defaultValue = "false") boolean favorites) {
        return favorites
                ? repository.findByOwnerAndFavoriteTrueOrderByCreatedAtDesc(me)
                : repository.findByOwnerOrderByCreatedAtDesc(me);
    }

    @GetMapping("/{id}")
    public Quote get(@AuthenticationPrincipal User me, @PathVariable Long id) {
        return Ownership.requireOwned(repository.findById(id), me, "Quote", id);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public Quote create(@AuthenticationPrincipal User me, @Valid @RequestBody Quote quote) {
        quote.setId(null);
        quote.setOwner(me);
        return repository.save(quote);
    }

    @PutMapping("/{id}")
    public Quote update(@AuthenticationPrincipal User me, @PathVariable Long id,
                        @Valid @RequestBody Quote input) {
        Quote existing = Ownership.requireOwned(repository.findById(id), me, "Quote", id);
        existing.setText(input.getText());
        existing.setAuthor(input.getAuthor());
        existing.setSource(input.getSource());
        existing.setFavorite(input.isFavorite());
        return repository.save(existing);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@AuthenticationPrincipal User me, @PathVariable Long id) {
        Quote existing = Ownership.requireOwned(repository.findById(id), me, "Quote", id);
        repository.delete(existing);
        return ResponseEntity.noContent().build();
    }
}
