package com.dailytracker.memory;

import com.dailytracker.common.OwnedEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;
import jakarta.validation.constraints.NotBlank;

/**
 * Something the user wants to remember and not forget.
 */
@Entity
@Table(name = "memory_items")
public class MemoryItem extends OwnedEntity {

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
}
