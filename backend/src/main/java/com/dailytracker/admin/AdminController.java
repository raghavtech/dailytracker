package com.dailytracker.admin;

import com.dailytracker.admin.AdminDtos.AdminUserView;
import com.dailytracker.admin.AdminDtos.DiskUsage;
import com.dailytracker.admin.AdminDtos.PurgeResult;
import com.dailytracker.admin.AdminDtos.ResetPasswordRequest;
import com.dailytracker.admin.AdminDtos.RoleUpdateRequest;
import com.dailytracker.admin.AdminUserService.Scope;
import com.dailytracker.common.ResourceNotFoundException;
import com.dailytracker.user.Role;
import com.dailytracker.user.User;
import com.dailytracker.user.UserRepository;
import jakarta.validation.Valid;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

/**
 * Administrator-only account management: who exists, how much disk each person
 * uses, password resets, role grants, and bulk cleanup of a user's uploads.
 *
 * <p>The whole path is locked to {@code ROLE_ADMIN} in {@code SecurityConfig}.
 */
@RestController
@RequestMapping("/api/admin")
public class AdminController {

    private final UserRepository users;
    private final PasswordEncoder passwordEncoder;
    private final AdminUserService adminUsers;

    public AdminController(UserRepository users, PasswordEncoder passwordEncoder,
                           AdminUserService adminUsers) {
        this.users = users;
        this.passwordEncoder = passwordEncoder;
        this.adminUsers = adminUsers;
    }

    /** Every account with its disk usage. */
    @GetMapping("/users")
    public List<AdminUserView> list(@AuthenticationPrincipal User me) {
        Map<Long, DiskUsage> usage = adminUsers.usageByUser();
        return users.findAllByOrderByDisplayNameAscUsernameAsc().stream()
                .map(u -> view(u, usage.get(u.getId()), me))
                .toList();
    }

    /** Sets a new password for someone else — no current password needed. */
    @PutMapping("/users/{id}/password")
    public AdminUserView resetPassword(@AuthenticationPrincipal User me, @PathVariable Long id,
                                       @Valid @RequestBody ResetPasswordRequest req) {
        User user = require(id);
        user.setPasswordHash(passwordEncoder.encode(req.newPassword()));
        user = users.save(user);
        return view(user, adminUsers.usageFor(user), me);
    }

    /** Grants or revokes the admin role. */
    @PutMapping("/users/{id}/role")
    public AdminUserView updateRole(@AuthenticationPrincipal User me, @PathVariable Long id,
                                    @Valid @RequestBody RoleUpdateRequest req) {
        User user = require(id);
        if (user.getId().equals(me.getId()) && req.role() != Role.ADMIN) {
            throw new IllegalArgumentException("You cannot remove your own admin role");
        }
        if (user.getRole() == Role.ADMIN && req.role() != Role.ADMIN
                && users.countByRole(Role.ADMIN) <= 1) {
            throw new IllegalArgumentException("There must be at least one administrator");
        }
        user.setRole(req.role());
        user = users.save(user);
        return view(user, adminUsers.usageFor(user), me);
    }

    /**
     * Permanently deletes a user's uploads to free disk space.
     *
     * @param scope {@code files}, {@code pictures}, {@code videos}, or {@code all}
     */
    @DeleteMapping("/users/{id}/storage/{scope}")
    public PurgeResult purgeStorage(@AuthenticationPrincipal User me, @PathVariable Long id,
                                    @PathVariable String scope) {
        User user = require(id);
        Scope target = parseScope(scope);
        long[] result = adminUsers.purge(user, target);
        return new PurgeResult(target.name().toLowerCase(), result[0], result[1], adminUsers.usageFor(user));
    }

    private static Scope parseScope(String scope) {
        try {
            return Scope.valueOf(scope.trim().toUpperCase());
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException("Unknown storage scope '" + scope
                    + "' — expected files, pictures, videos, or all");
        }
    }

    private User require(Long id) {
        return users.findById(id).orElseThrow(() -> new ResourceNotFoundException("User", id));
    }

    private static AdminUserView view(User u, DiskUsage usage, User me) {
        DiskUsage safe = usage != null ? usage : new DiskUsage(0, 0, 0, 0, 0, 0, 0);
        return new AdminUserView(u.getId(), u.getUsername(), u.getDisplayNameOrUsername(),
                u.getRole(), AdminDtos.avatarUrl(u), u.getCreatedAt(), safe,
                u.getId().equals(me.getId()));
    }
}
