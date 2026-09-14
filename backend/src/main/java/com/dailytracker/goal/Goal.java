package com.dailytracker.goal;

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
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;

import java.time.LocalDate;

/**
 * A personal goal with a target date and progress tracking.
 */
@Entity
@EntityListeners(BrainSourceListener.class)
@Table(name = "goals")
public class Goal extends OwnedEntity implements BrainSource {

    public enum Status { ACTIVE, ACHIEVED, PAUSED, DROPPED }

    @NotBlank
    private String title;

    @Column(length = 4000)
    private String description;

    private String category;

    private LocalDate targetDate;

    @Min(0)
    @Max(100)
    private int progress;

    @Enumerated(EnumType.STRING)
    private Status status = Status.ACTIVE;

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

    public String getCategory() {
        return category;
    }

    public void setCategory(String category) {
        this.category = category;
    }

    public LocalDate getTargetDate() {
        return targetDate;
    }

    public void setTargetDate(LocalDate targetDate) {
        this.targetDate = targetDate;
    }

    public int getProgress() {
        return progress;
    }

    public void setProgress(int progress) {
        this.progress = progress;
    }

    public Status getStatus() {
        return status;
    }

    public void setStatus(Status status) {
        this.status = status;
    }

    // ----- Second Brain -----
    @Override
    public BrainSourceType brainType() { return BrainSourceType.GOAL; }

    @Override
    public String brainTitle() { return title; }

    @Override
    public String brainText() {
        return BrainSource.join(description, category == null ? null : "Area: " + category,
                "Status: " + status + " · " + progress + "% done"
                        + (targetDate == null ? "" : " · target " + targetDate));
    }

    @Override
    public String brainTags() { return category; }

    @Override
    public double brainSalience() { return status == Status.ACTIVE ? 0.65 : 0.35; }
}
