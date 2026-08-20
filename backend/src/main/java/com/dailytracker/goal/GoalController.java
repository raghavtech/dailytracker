package com.dailytracker.goal;

import com.dailytracker.common.Ownership;
import com.dailytracker.user.User;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/goals")
public class GoalController {

    private final GoalRepository repository;

    public GoalController(GoalRepository repository) {
        this.repository = repository;
    }

    @GetMapping
    public List<Goal> list(@AuthenticationPrincipal User me,
                           @RequestParam(required = false) Goal.Status status) {
        return status != null
                ? repository.findByOwnerAndStatusOrderByTargetDateAsc(me, status)
                : repository.findByOwnerOrderByTargetDateAscCreatedAtDesc(me);
    }

    @GetMapping("/{id}")
    public Goal get(@AuthenticationPrincipal User me, @PathVariable Long id) {
        return Ownership.requireOwned(repository.findById(id), me, "Goal", id);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public Goal create(@AuthenticationPrincipal User me, @Valid @RequestBody Goal goal) {
        goal.setId(null);
        goal.setOwner(me);
        return repository.save(goal);
    }

    @PutMapping("/{id}")
    public Goal update(@AuthenticationPrincipal User me, @PathVariable Long id,
                       @Valid @RequestBody Goal input) {
        Goal existing = Ownership.requireOwned(repository.findById(id), me, "Goal", id);
        existing.setTitle(input.getTitle());
        existing.setDescription(input.getDescription());
        existing.setCategory(input.getCategory());
        existing.setTargetDate(input.getTargetDate());
        existing.setProgress(input.getProgress());
        existing.setStatus(input.getStatus());
        return repository.save(existing);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@AuthenticationPrincipal User me, @PathVariable Long id) {
        Goal existing = Ownership.requireOwned(repository.findById(id), me, "Goal", id);
        repository.delete(existing);
        return ResponseEntity.noContent().build();
    }
}
