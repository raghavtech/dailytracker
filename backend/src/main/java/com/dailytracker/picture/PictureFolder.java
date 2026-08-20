package com.dailytracker.picture;

import com.dailytracker.common.OwnedEntity;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;
import jakarta.validation.constraints.NotBlank;

/** A named album/folder that groups a user's pictures. */
@Entity
@Table(name = "picture_folders")
public class PictureFolder extends OwnedEntity {

    @NotBlank
    private String name;

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }
}
