package com.dailytracker.file;

import com.dailytracker.common.OwnedEntity;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;

/**
 * Metadata for an important file the user uploaded. The bytes live on disk;
 * this row records where and what.
 */
@Entity
@Table(name = "stored_files")
public class StoredFile extends OwnedEntity {

    /** Generated unique name on disk. */
    private String storedName;

    /** Name as uploaded by the user. */
    private String originalName;

    private String contentType;

    private long size;

    private String description;

    /** Comma-separated tags. */
    private String tags;

    public String getStoredName() {
        return storedName;
    }

    public void setStoredName(String storedName) {
        this.storedName = storedName;
    }

    public String getOriginalName() {
        return originalName;
    }

    public void setOriginalName(String originalName) {
        this.originalName = originalName;
    }

    public String getContentType() {
        return contentType;
    }

    public void setContentType(String contentType) {
        this.contentType = contentType;
    }

    public long getSize() {
        return size;
    }

    public void setSize(long size) {
        this.size = size;
    }

    public String getDescription() {
        return description;
    }

    public void setDescription(String description) {
        this.description = description;
    }

    public String getTags() {
        return tags;
    }

    public void setTags(String tags) {
        this.tags = tags;
    }
}
