package com.dailytracker.user;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.CommandLineRunner;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

/**
 * Makes sure exactly one account starts out as administrator.
 *
 * <p>Accounts created before roles existed have a null role in the database. On
 * startup those are backfilled: the configured admin username becomes
 * {@link Role#ADMIN}, everyone else becomes {@link Role#USER}. Roles already set
 * are left alone, so grants made from the admin screen survive restarts — the one
 * exception is a database with no admin at all, where the configured account is
 * promoted again so nobody can be locked out.
 *
 * <p>Configure with {@code dailytracker.admin.username} (env {@code DT_ADMIN_USERNAME}).
 */
@Component
public class RoleBootstrap implements CommandLineRunner {

    private static final Logger log = LoggerFactory.getLogger(RoleBootstrap.class);

    private final UserRepository users;
    private final String adminUsername;

    public RoleBootstrap(UserRepository users,
                         @Value("${dailytracker.admin.username:}") String adminUsername) {
        this.users = users;
        this.adminUsername = adminUsername == null ? "" : adminUsername.trim();
    }

    @Override
    @Transactional
    public void run(String... args) {
        List<User> all = users.findAllByOrderByIdAsc();
        if (all.isEmpty()) {
            return; // fresh install: the first signup becomes admin instead
        }

        for (User user : all) {
            if (user.getRoleOrNull() == null) {
                user.setRole(isDesignatedAdmin(user) ? Role.ADMIN : Role.USER);
                users.save(user);
                log.info("Assigned role {} to existing user '{}'", user.getRole(), user.getUsername());
            }
        }

        if (users.countByRole(Role.ADMIN) == 0) {
            all.stream()
                    .filter(this::isDesignatedAdmin)
                    .findFirst()
                    .ifPresent(user -> {
                        user.setRole(Role.ADMIN);
                        users.save(user);
                        log.info("Restored admin role for '{}' (no administrator existed)", user.getUsername());
                    });
        }
    }

    private boolean isDesignatedAdmin(User user) {
        return !adminUsername.isBlank() && adminUsername.equalsIgnoreCase(user.getUsername());
    }
}
