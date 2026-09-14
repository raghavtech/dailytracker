package com.dailytracker.contact;

import com.dailytracker.brain.BrainSource;
import com.dailytracker.brain.BrainSourceListener;
import com.dailytracker.brain.BrainSourceType;
import com.dailytracker.common.OwnedEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EntityListeners;
import jakarta.persistence.Table;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;

/**
 * A personal or professional contact / connection.
 */
@Entity
@EntityListeners(BrainSourceListener.class)
@Table(name = "contacts")
public class Contact extends OwnedEntity implements BrainSource {

    @NotBlank
    private String name;

    @Email
    private String email;

    private String phone;

    private String company;

    private String role;

    /** e.g. "Friend", "Colleague", "Mentor". */
    private String relationship;

    /** Comma-separated tags. */
    private String tags;

    @Column(length = 4000)
    private String notes;

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public String getEmail() {
        return email;
    }

    public void setEmail(String email) {
        this.email = email;
    }

    public String getPhone() {
        return phone;
    }

    public void setPhone(String phone) {
        this.phone = phone;
    }

    public String getCompany() {
        return company;
    }

    public void setCompany(String company) {
        this.company = company;
    }

    public String getRole() {
        return role;
    }

    public void setRole(String role) {
        this.role = role;
    }

    public String getRelationship() {
        return relationship;
    }

    public void setRelationship(String relationship) {
        this.relationship = relationship;
    }

    public String getTags() {
        return tags;
    }

    public void setTags(String tags) {
        this.tags = tags;
    }

    public String getNotes() {
        return notes;
    }

    public void setNotes(String notes) {
        this.notes = notes;
    }

    // ----- Second Brain -----
    @Override
    public BrainSourceType brainType() { return BrainSourceType.CONTACT; }

    @Override
    public String brainTitle() { return name; }

    @Override
    public String brainText() {
        String who = BrainSource.join(role, company == null ? null : "at " + company).replace("\n\nat ", " at ");
        return BrainSource.join(who, relationship, notes);
    }

    @Override
    public String brainTags() { return tags; }

    @Override
    public double brainSalience() { return 0.45; }
}
