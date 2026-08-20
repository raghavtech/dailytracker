package com.dailytracker.activity;

import com.dailytracker.common.Ownership;
import com.dailytracker.user.User;
import jakarta.validation.Valid;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.util.List;

@RestController
@RequestMapping("/api/activities")
public class ActivityController {

    private final ActivityRepository repository;

    public ActivityController(ActivityRepository repository) {
        this.repository = repository;
    }

    @GetMapping
    public List<Activity> list(
            @AuthenticationPrincipal User me,
            @RequestParam(required = false)
            @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
        if (date != null) {
            return repository.findByOwnerAndActivityDateOrderByCreatedAtDesc(me, date);
        }
        return repository.findByOwnerOrderByActivityDateDescCreatedAtDesc(me);
    }

    @GetMapping("/{id}")
    public Activity get(@AuthenticationPrincipal User me, @PathVariable Long id) {
        return Ownership.requireOwned(repository.findById(id), me, "Activity", id);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public Activity create(@AuthenticationPrincipal User me, @Valid @RequestBody Activity activity) {
        activity.setId(null);
        activity.setOwner(me);
        return repository.save(activity);
    }

    @PutMapping("/{id}")
    public Activity update(@AuthenticationPrincipal User me, @PathVariable Long id,
                           @Valid @RequestBody Activity input) {
        Activity existing = Ownership.requireOwned(repository.findById(id), me, "Activity", id);
        existing.setTitle(input.getTitle());
        existing.setDescription(input.getDescription());
        existing.setCategory(input.getCategory());
        existing.setActivityDate(input.getActivityDate());
        existing.setDurationMinutes(input.getDurationMinutes());
        return repository.save(existing);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@AuthenticationPrincipal User me, @PathVariable Long id) {
        Activity existing = Ownership.requireOwned(repository.findById(id), me, "Activity", id);
        repository.delete(existing);
        return ResponseEntity.noContent().build();
    }
}
