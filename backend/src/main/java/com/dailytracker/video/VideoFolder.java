package com.dailytracker.video;

import com.dailytracker.common.OwnedEntity;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;
import jakarta.validation.constraints.NotBlank;

/** A named folder that groups a user's videos. */
@Entity
@Table(name = "video_folders")
public class VideoFolder extends OwnedEntity {

    @NotBlank
    private String name;

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }
}
