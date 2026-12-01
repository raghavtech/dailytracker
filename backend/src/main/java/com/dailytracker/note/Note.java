package com.dailytracker.note;

import com.dailytracker.common.OwnedEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;
import jakarta.validation.constraints.NotBlank;

/**
 * A free-form note.
 */
@Entity
@Table(name = "notes")
public class Note extends OwnedEntity {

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
}
