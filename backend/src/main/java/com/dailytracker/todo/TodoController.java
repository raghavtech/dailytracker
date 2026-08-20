package com.dailytracker.todo;

import com.dailytracker.common.Ownership;
import com.dailytracker.user.User;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.time.Instant;
import java.util.List;

@RestController
@RequestMapping("/api/todos")
public class TodoController {

    private final TodoRepository repository;

    public TodoController(TodoRepository repository) {
        this.repository = repository;
    }

    @GetMapping
    public List<Todo> list(@AuthenticationPrincipal User me,
                           @RequestParam(required = false) Todo.Horizon horizon,
                           @RequestParam(required = false) Todo.Status status) {
        if (horizon != null) {
            return repository.findByOwnerAndHorizonOrderByTargetDateAscCreatedAtDesc(me, horizon);
        }
        if (status != null) {
            return repository.findByOwnerAndStatusOrderByTargetDateAsc(me, status);
        }
        return repository.findByOwnerOrderByTargetDateAscCreatedAtDesc(me);
    }

    @GetMapping("/{id}")
    public Todo get(@AuthenticationPrincipal User me, @PathVariable Long id) {
        return Ownership.requireOwned(repository.findById(id), me, "Todo", id);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public Todo create(@AuthenticationPrincipal User me, @Valid @RequestBody Todo todo) {
        todo.setId(null);
        todo.setOwner(me);
        applyCompletion(todo);
        return repository.save(todo);
    }

    @PutMapping("/{id}")
    public Todo update(@AuthenticationPrincipal User me, @PathVariable Long id,
                       @Valid @RequestBody Todo input) {
        Todo existing = Ownership.requireOwned(repository.findById(id), me, "Todo", id);
        existing.setTitle(input.getTitle());
        existing.setDescription(input.getDescription());
        existing.setHorizon(input.getHorizon());
        existing.setStatus(input.getStatus());
        existing.setPriority(input.getPriority());
        existing.setTargetDate(input.getTargetDate());
        applyCompletion(existing);
        return repository.save(existing);
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@AuthenticationPrincipal User me, @PathVariable Long id) {
        Todo existing = Ownership.requireOwned(repository.findById(id), me, "Todo", id);
        repository.delete(existing);
        return ResponseEntity.noContent().build();
    }

    /** Stamps or clears the completion time based on status. */
    private void applyCompletion(Todo todo) {
        if (todo.getStatus() == Todo.Status.DONE && todo.getCompletedAt() == null) {
            todo.setCompletedAt(Instant.now());
        } else if (todo.getStatus() != Todo.Status.DONE) {
            todo.setCompletedAt(null);
        }
    }
}
