package com.dailytracker.memory;

import com.dailytracker.user.User;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface MemoryItemRepository extends JpaRepository<MemoryItem, Long> {

    List<MemoryItem> findByOwnerOrderByPinnedDescUpdatedAtDesc(User owner);

    @Modifying
    @Query("update MemoryItem m set m.owner = :owner where m.owner is null")
    void claimOrphans(@Param("owner") User owner);
}
