package com.dailytracker.brain;

import com.dailytracker.common.BaseEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Index;
import jakarta.persistence.Table;

import java.util.Arrays;
import java.util.List;

/** Metadata for a dreamt-up INSIGHT thought: which thoughts it combined and what the user did with it. */
@Entity
@Table(name = "brain_insights", indexes = @Index(name = "idx_insight_owner", columnList = "ownerId"))
public class Insight extends BaseEntity {

    public enum Status { NEW, KEPT, DISMISSED, ACTED }

    @Column(nullable = false)
    private Long ownerId;

    @Column(nullable = false)
    private Long thoughtId;

    /** Comma-separated parent thought ids, ascending. */
    @Column(nullable = false)
    private String parentIds;

    @Column(length = 2000)
    private String whyNonObvious;

    @Column(length = 1000)
    private String firstStep;

    /** Model's own 1–5 rating. */
    private int score;

    /** 1 − max similarity to any existing thought at birth. */
    private double novelty;

    @Enumerated(EnumType.STRING)
    private Status status = Status.NEW;

    /** When ACTED: TODO / GOAL / NOTE. */
    private String actedAs;

    /** CLAUDE or OLLAMA (with model). */
    private String generatedBy;

    public List<Long> parents() {
        return Arrays.stream(parentIds.split(",")).filter(s -> !s.isBlank()).map(Long::valueOf).toList();
    }

    public Long getOwnerId() { return ownerId; }
    public void setOwnerId(Long ownerId) { this.ownerId = ownerId; }
    public Long getThoughtId() { return thoughtId; }
    public void setThoughtId(Long thoughtId) { this.thoughtId = thoughtId; }
    public String getParentIds() { return parentIds; }
    public void setParentIds(String parentIds) { this.parentIds = parentIds; }
    public String getWhyNonObvious() { return whyNonObvious; }
    public void setWhyNonObvious(String whyNonObvious) { this.whyNonObvious = whyNonObvious; }
    public String getFirstStep() { return firstStep; }
    public void setFirstStep(String firstStep) { this.firstStep = firstStep; }
    public int getScore() { return score; }
    public void setScore(int score) { this.score = score; }
    public double getNovelty() { return novelty; }
    public void setNovelty(double novelty) { this.novelty = novelty; }
    public Status getStatus() { return status; }
    public void setStatus(Status status) { this.status = status; }
    public String getActedAs() { return actedAs; }
    public void setActedAs(String actedAs) { this.actedAs = actedAs; }
    public String getGeneratedBy() { return generatedBy; }
    public void setGeneratedBy(String generatedBy) { this.generatedBy = generatedBy; }
}
