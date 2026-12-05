package com.dailytracker.article;

import com.dailytracker.common.OwnedEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import jakarta.validation.constraints.NotBlank;

/**
 * A bookmark category the user created themselves, so it's offered (in the web app
 * and the extension's right-click menu) even before any bookmark is filed under it.
 */
@Entity
@Table(name = "bookmark_categories",
        uniqueConstraints = @UniqueConstraint(columnNames = {"owner_id", "name"}))
public class BookmarkCategory extends OwnedEntity {

    @NotBlank
    @Column(nullable = false)
    private String name;

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }
}
