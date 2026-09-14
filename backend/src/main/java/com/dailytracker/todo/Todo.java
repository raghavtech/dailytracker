package com.dailytracker.todo;

import com.dailytracker.brain.BrainSource;
import com.dailytracker.brain.BrainSourceListener;
import com.dailytracker.brain.BrainSourceType;
import com.dailytracker.common.OwnedEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EntityListeners;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Table;
import jakarta.validation.constraints.NotBlank;

import java.time.Instant;
import java.time.LocalDate;

/**
 * A task to complete, either short-term or longer-term, with an optional target date.
 */
@Entity
@EntityListeners(BrainSourceListener.class)
@Table(name = "todos")
public class Todo extends OwnedEntity implements BrainSource {

    public enum Horizon { SHORT_TERM, LONG_TERM }

    public enum Status { TODO, IN_PROGRESS, DONE }

    public enum Priority { LOW, MEDIUM, HIGH }

    @NotBlank
    private String title;

    @Column(length = 4000)
    private String description;

    @Enumerated(EnumType.STRING)
    private Horizon horizon = Horizon.SHORT_TERM;

    @Enumerated(EnumType.STRING)
    private Status status = Status.TODO;

    @Enumerated(EnumType.STRING)
    private Priority priority = Priority.MEDIUM;

    private LocalDate targetDate;

    private Instant completedAt;

    public String getTitle() {
        return title;
    }

    public void setTitle(String title) {
        this.title = title;
    }

    public String getDescription() {
        return description;
    }

    public void setDescription(String description) {
        this.description = description;
    }

    public Horizon getHorizon() {
        return horizon;
    }

    public void setHorizon(Horizon horizon) {
        this.horizon = horizon;
    }

    public Status getStatus() {
        return status;
    }

    public void setStatus(Status status) {
        this.status = status;
    }

    public Priority getPriority() {
        return priority;
    }

    public void setPriority(Priority priority) {
        this.priority = priority;
    }

    public LocalDate getTargetDate() {
        return targetDate;
    }

    public void setTargetDate(LocalDate targetDate) {
        this.targetDate = targetDate;
    }

    public Instant getCompletedAt() {
        return completedAt;
    }

    public void setCompletedAt(Instant completedAt) {
        this.completedAt = completedAt;
    }

    // ----- Second Brain -----
    @Override
    public BrainSourceType brainType() { return BrainSourceType.TODO; }

    @Override
    public String brainTitle() { return title; }

    @Override
    public String brainText() {
        return BrainSource.join(description, status + " · " + priority + " priority"
                + (targetDate == null ? "" : " · due " + targetDate));
    }

    @Override
    public String brainTags() { return null; }

    @Override
    public double brainSalience() {
        if (status == Status.DONE) return 0.2;
        return priority == Priority.HIGH ? 0.6 : priority == Priority.MEDIUM ? 0.45 : 0.3;
    }
}
