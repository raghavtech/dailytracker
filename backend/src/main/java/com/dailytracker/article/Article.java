package com.dailytracker.article;

import com.dailytracker.brain.BrainSource;
import com.dailytracker.brain.BrainSourceListener;
import com.dailytracker.brain.BrainSourceType;
import com.dailytracker.common.OwnedEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EntityListeners;
import jakarta.persistence.Table;
import jakarta.validation.constraints.NotBlank;

import java.time.LocalDate;

/**
 * An interesting article the user read, with a link and personal notes.
 */
@Entity
@EntityListeners(BrainSourceListener.class)
@Table(name = "articles")
public class Article extends OwnedEntity implements BrainSource {

    /** Optional — the API derives a readable title from the URL when this is blank. */
    private String title;

    @NotBlank
    private String url;

    private String source;

    /** Primary topic/shelf this bookmark lives under, e.g. "Inference & Serving". */
    private String category;

    @Column(length = 4000)
    private String notes;

    /** Comma-separated tags. */
    private String tags;

    private LocalDate readDate;

    private boolean favorite;

    public String getTitle() {
        return title;
    }

    public void setTitle(String title) {
        this.title = title;
    }

    public String getUrl() {
        return url;
    }

    public void setUrl(String url) {
        this.url = url;
    }

    public String getSource() {
        return source;
    }

    public void setSource(String source) {
        this.source = source;
    }

    public String getCategory() {
        return category;
    }

    public void setCategory(String category) {
        this.category = category;
    }

    public String getNotes() {
        return notes;
    }

    public void setNotes(String notes) {
        this.notes = notes;
    }

    public String getTags() {
        return tags;
    }

    public void setTags(String tags) {
        this.tags = tags;
    }

    public LocalDate getReadDate() {
        return readDate;
    }

    public void setReadDate(LocalDate readDate) {
        this.readDate = readDate;
    }

    public boolean isFavorite() {
        return favorite;
    }

    public void setFavorite(boolean favorite) {
        this.favorite = favorite;
    }

    // ----- Second Brain -----
    @Override
    public BrainSourceType brainType() { return BrainSourceType.ARTICLE; }

    @Override
    public String brainTitle() { return title == null || title.isBlank() ? url : title; }

    @Override
    public String brainText() {
        return BrainSource.join(notes, category == null ? null : "Shelf: " + category,
                source == null ? null : "Source: " + source, url);
    }

    @Override
    public String brainTags() { return tags; }

    @Override
    public double brainSalience() { return favorite ? 0.55 : 0.3; }
}
