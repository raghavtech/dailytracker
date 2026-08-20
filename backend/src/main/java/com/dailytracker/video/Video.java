package com.dailytracker.video;

import com.dailytracker.common.OwnedEntity;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Table;

/**
 * Metadata for an uploaded video. Bytes live on disk; this row records where and what.
 */
@Entity
@Table(name = "videos")
public class Video extends OwnedEntity {

    /** Whether a browser-playable (H.264 MP4) version is needed/available. */
    public enum TranscodeState { NOT_NEEDED, PENDING, DONE, FAILED }

    private String storedName;

    private String originalName;

    private String contentType;

    private long size;

    private String caption;

    /** Comma-separated tags. */
    private String tags;

    /** The folder this video belongs to, or null when unfiled. */
    private Long folderId;

    /** State of browser-compatibility conversion. Null = not yet evaluated. */
    @Enumerated(EnumType.STRING)
    private TranscodeState transcodeState;

    /** Stored filename of the transcoded H.264 MP4, or null if none. */
    private String transcodedName;

    public TranscodeState getTranscodeState() {
        return transcodeState;
    }

    public void setTranscodeState(TranscodeState transcodeState) {
        this.transcodeState = transcodeState;
    }

    public String getTranscodedName() {
        return transcodedName;
    }

    public void setTranscodedName(String transcodedName) {
        this.transcodedName = transcodedName;
    }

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
