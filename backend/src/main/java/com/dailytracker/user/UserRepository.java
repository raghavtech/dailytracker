package com.dailytracker.user;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface UserRepository extends JpaRepository<User, Long> {

    Optional<User> findByUsername(String username);

    Optional<User> findByApiToken(String apiToken);

    boolean existsByUsername(String username);

    List<User> findAllByOrderByDisplayNameAscUsernameAsc();

    /** Oldest account first — used to pick the bootstrap admin. */
    List<User> findAllByOrderByIdAsc();

    long countByRole(Role role);
}
