package com.dailytracker.memory;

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
 * Something the user wants to remember and not forget.
 */
@Entity
@EntityListeners(BrainSourceListener.class)
@Table(name = "memory_items")
public class MemoryItem extends OwnedEntity implements BrainSource {

    @NotBlank
    private String title;

    @Column(length = 8000)
    private String content;

    /** Comma-separated tags. */
    private String tags;

    private boolean pinned;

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

    public boolean isPinned() {
        return pinned;
    }

    public void setPinned(boolean pinned) {
        this.pinned = pinned;
    }

    // ----- Second Brain -----
    @Override
    public BrainSourceType brainType() { return BrainSourceType.MEMORY; }

    @Override
    public String brainTitle() { return title; }

    @Override
    public String brainText() { return content; }

    @Override
    public String brainTags() { return tags; }

    @Override
    public double brainSalience() { return pinned ? 0.7 : 0.4; }
}
