package com.dailytracker.user;

import jakarta.validation.constraints.NotBlank;

/** Request/response shapes for the auth and profile endpoints. */
public final class AuthDtos {

    private AuthDtos() {
    }

    public record SignupRequest(
            @NotBlank String username,
            @NotBlank String password,
            String displayName) {
    }

    public record LoginRequest(
            @NotBlank String username,
            @NotBlank String password) {
    }

    public record ProfileUpdateRequest(
            @NotBlank String username,
            String displayName) {
    }

    public record PasswordChangeRequest(
            @NotBlank String currentPassword,
            @NotBlank String newPassword) {
    }

    /** Current-user info returned to the SPA. Includes the extension token and role. */
    public record MeResponse(Long id, String username, String displayName,
                             String apiToken, String avatarUrl, Role role) {
        public static MeResponse of(User u) {
            return new MeResponse(u.getId(), u.getUsername(), u.getDisplayNameOrUsername(),
                    u.getApiToken(), buildAvatarUrl(u), u.getRole());
        }
    }

    /** Lightweight user info for pickers (no token, no hash). */
    public record UserSummary(Long id, String username, String displayName, String avatarUrl) {
        public static UserSummary of(User u) {
            return new UserSummary(u.getId(), u.getUsername(), u.getDisplayNameOrUsername(), buildAvatarUrl(u));
        }
    }

    /** Avatar URL with a cache-busting version, or null when the user has no avatar. */
    static String buildAvatarUrl(User u) {
        if (u.getAvatarStoredName() == null) {
            return null;
        }
        long v = u.getUpdatedAt() != null ? u.getUpdatedAt().toEpochMilli() : 0L;
        return "/api/users/" + u.getId() + "/avatar?v=" + v;
    }
}
