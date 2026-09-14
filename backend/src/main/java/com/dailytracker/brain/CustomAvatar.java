package com.dailytracker.brain;

import com.dailytracker.common.OwnedEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;

/** A talking face a user uploaded for their own brain (a GLB with lip-sync blend shapes). */
@Entity
@Table(name = "brain_custom_avatars")
public class CustomAvatar extends OwnedEntity {

    @Column(nullable = false)
    private String name;

    /** Generated file name inside the custom avatars folder. */
    @Column(nullable = false)
    private String storedName;

    private long sizeBytes;

    /** F or M — picks body language and poses. */
    private String body;

    private String voice;

    /** Rig preset for known creators ("avaturn"), or "none". */
    private String rig;

    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
    public String getStoredName() { return storedName; }
    public void setStoredName(String storedName) { this.storedName = storedName; }
    public long getSizeBytes() { return sizeBytes; }
    public void setSizeBytes(long sizeBytes) { this.sizeBytes = sizeBytes; }
    public String getBody() { return body; }
    public void setBody(String body) { this.body = body; }
    public String getVoice() { return voice; }
    public void setVoice(String voice) { this.voice = voice; }
    public String getRig() { return rig; }
    public void setRig(String rig) { this.rig = rig; }
}
