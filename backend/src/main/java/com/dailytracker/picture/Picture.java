package com.dailytracker.picture;

import com.dailytracker.common.OwnedEntity;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;

/**
 * Metadata for an uploaded picture. Bytes live on disk.
 */
@Entity
@Table(name = "pictures")
public class Picture extends OwnedEntity {

    private String storedName;

    private String originalName;

    private String contentType;

    private long size;

    private String caption;

    /** Comma-separated tags. */
    private String tags;

    /** The folder this picture belongs to, or null when unfiled. */
    private Long folderId;

    public Long getFolderId() {
        return folderId;
    }

    public void setFolderId(Long folderId) {
        this.folderId = folderId;
    }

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

    public String getCaption() {
        return caption;
    }

    public void setCaption(String caption) {
        this.caption = caption;
    }

    public String getTags() {
        return tags;
    }

    public void setTags(String tags) {
        this.tags = tags;
    }
}
