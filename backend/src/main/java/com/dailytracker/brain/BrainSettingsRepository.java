package com.dailytracker.brain;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;

public interface BrainSettingsRepository extends JpaRepository<BrainSettings, Long> {

    Optional<BrainSettings> findByOwnerId(Long ownerId);
}
