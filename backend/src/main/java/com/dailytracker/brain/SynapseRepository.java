package com.dailytracker.brain;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface SynapseRepository extends JpaRepository<Synapse, Long> {

    List<Synapse> findByOwnerId(Long ownerId);

    Optional<Synapse> findFirstByFromIdAndToId(Long fromId, Long toId);

    @Query("select s from Synapse s where s.fromId = :id or s.toId = :id")
    List<Synapse> touching(@Param("id") Long thoughtId);

    @Query("select s from Synapse s where s.fromId in :ids or s.toId in :ids")
    List<Synapse> touchingAny(@Param("ids") Collection<Long> thoughtIds);

    long countByOwnerId(Long ownerId);

    @Modifying
    @Transactional
    @Query("delete from Synapse s where s.fromId = :id or s.toId = :id")
    void deleteTouching(@Param("id") Long thoughtId);
}
