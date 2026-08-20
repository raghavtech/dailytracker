package com.dailytracker.user;

import com.dailytracker.common.BaseEntity;
import com.fasterxml.jackson.annotation.JsonIgnore;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Table;
import jakarta.validation.constraints.NotBlank;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.userdetails.UserDetails;

import java.util.ArrayList;
import java.util.Collection;
import java.util.List;

/**
 * A family member's account. Also serves as the Spring Security principal, so it
 * implements {@link UserDetails}. Does not extend {@code OwnedEntity} — a user is
 * not owned by anyone.
 */
@Entity
@Table(name = "users")
public class User extends BaseEntity implements UserDetails {

    /** The login id chosen at signup. */
    @NotBlank
    @Column(nullable = false, unique = true)
    private String username;

    @JsonIgnore
    @Column(nullable = false)
    private String passwordHash;

    /** Friendly name shown on the calendar and user menu. */
    private String displayName;

    /** Opaque token the browser extension uses to authenticate as this user. */
    @JsonIgnore
    @Column(unique = true)
    private String apiToken;

    /**
     * Access level. Null for rows created before roles existed — treated as
     * {@link Role#USER}; {@code RoleBootstrap} backfills those on startup.
     */
    @Enumerated(EnumType.STRING)
    private Role role;

    /** Generated on-disk name of the avatar image, or null if none set. */
    private String avatarStoredName;

    private String avatarContentType;

    public Role getRole() {
        return role == null ? Role.USER : role;
    }

    /** The raw stored value — null means "never assigned", which RoleBootstrap fills in. */
    @JsonIgnore
    public Role getRoleOrNull() {
        return role;
    }

    public void setRole(Role role) {
        this.role = role;
    }

    @JsonIgnore
    public boolean isAdmin() {
        return getRole() == Role.ADMIN;
    }

    public String getDisplayNameOrUsername() {
        return (displayName == null || displayName.isBlank()) ? username : displayName;
    }

    public String getAvatarStoredName() {
        return avatarStoredName;
    }

    public void setAvatarStoredName(String avatarStoredName) {
        this.avatarStoredName = avatarStoredName;
    }

    public String getAvatarContentType() {
        return avatarContentType;
    }

    public void setAvatarContentType(String avatarContentType) {
        this.avatarContentType = avatarContentType;
    }

    // ----- plain accessors -----
    @Override
    public String getUsername() {
        return username;
    }

    public void setUsername(String username) {
        this.username = username;
    }

    public String getPasswordHash() {
        return passwordHash;
    }

    public void setPasswordHash(String passwordHash) {
        this.passwordHash = passwordHash;
    }

    public String getDisplayName() {
        return displayName;
    }

    public void setDisplayName(String displayName) {
        this.displayName = displayName;
    }

    public String getApiToken() {
        return apiToken;
    }

    public void setApiToken(String apiToken) {
        this.apiToken = apiToken;
    }

    // ----- UserDetails -----
    @Override
    @JsonIgnore
    public String getPassword() {
        return passwordHash;
    }

    @Override
    @JsonIgnore
    public Collection<? extends GrantedAuthority> getAuthorities() {
        List<GrantedAuthority> authorities = new ArrayList<>();
        authorities.add(new SimpleGrantedAuthority("ROLE_USER"));
        if (isAdmin()) {
            authorities.add(new SimpleGrantedAuthority("ROLE_ADMIN"));
        }
        return authorities;
    }

    @Override
    @JsonIgnore
    public boolean isAccountNonExpired() {
        return true;
    }

    @Override
    @JsonIgnore
    public boolean isAccountNonLocked() {
        return true;
    }

    @Override
    @JsonIgnore
    public boolean isCredentialsNonExpired() {
        return true;
    }

    @Override
    @JsonIgnore
    public boolean isEnabled() {
        return true;
    }
}
