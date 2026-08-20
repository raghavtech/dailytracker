package com.dailytracker.admin;

import com.dailytracker.user.Role;
import com.dailytracker.user.User;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;

import java.time.Instant;

/** Request/response shapes for the admin screen. */
public final class AdminDtos {

    private AdminDtos() {
    }

    /** Bytes and item counts a user occupies, split by media type. */
    public record DiskUsage(long filesBytes, long picturesBytes, long videosBytes, long totalBytes,
                            long filesCount, long picturesCount, long videosCount) {
    }

    /** One row of the admin user table. Never carries a password hash or API token. */
    public record AdminUserView(Long id, String username, String displayName, Role role,
                                String avatarUrl, Instant createdAt, DiskUsage usage,
                                boolean self) {
    }

    public record ResetPasswordRequest(@NotBlank String newPassword) {
    }

    public record RoleUpdateRequest(@NotNull Role role) {
    }

    /** What a purge actually removed, so the UI can confirm the freed space. */
    public record PurgeResult(String scope, long deletedItems, long freedBytes, DiskUsage usage) {
    }

    static String avatarUrl(User u) {
        if (u.getAvatarStoredName() == null) {
            return null;
        }
        long v = u.getUpdatedAt() != null ? u.getUpdatedAt().toEpochMilli() : 0L;
        return "/api/users/" + u.getId() + "/avatar?v=" + v;
    }
}
