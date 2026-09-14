package com.dailytracker.note;

import com.dailytracker.brain.BrainSource;
import com.dailytracker.brain.BrainSourceListener;
import com.dailytracker.brain.BrainSourceType;
import com.dailytracker.common.OwnedEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EntityListeners;
import jakarta.persistence.Table;
import jakarta.validation.constraints.NotBlank;

/**
 * A free-form note.
 */
@Entity
@EntityListeners(BrainSourceListener.class)
@Table(name = "notes")
public class Note extends OwnedEntity implements BrainSource {

    @NotBlank
    private String title;

    @Column(length = 16000)
    private String content;

    /** Comma-separated tags. */
    private String tags;

    public String getTitle() {
        return title;
    }

    public void setTitle(String title) {
        this.title = title;
    }

    public String getContent() {
        return content;
    }

    public void setContent(String content) {
        this.content = content;
    }

    public String getTags() {
        return tags;
    }

    public void setTags(String tags) {
        this.tags = tags;
    }

    // ----- Second Brain -----
    @Override
    public BrainSourceType brainType() { return BrainSourceType.NOTE; }

    @Override
    public String brainTitle() { return title; }

    @Override
    public String brainText() { return content; }

    @Override
    public String brainTags() { return tags; }

    @Override
    public double brainSalience() { return 0.35; }
}
