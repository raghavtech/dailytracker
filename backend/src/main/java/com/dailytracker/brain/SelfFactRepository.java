package com.dailytracker.brain;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface SelfFactRepository extends JpaRepository<SelfFact, Long> {

    List<SelfFact> findByOwnerIdOrderByCategoryAscUpdatedAtDesc(Long ownerId);
}
