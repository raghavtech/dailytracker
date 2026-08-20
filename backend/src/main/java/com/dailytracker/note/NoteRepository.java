package com.dailytracker.note;

import com.dailytracker.user.User;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface NoteRepository extends JpaRepository<Note, Long> {

    List<Note> findByOwnerOrderByUpdatedAtDesc(User owner);

    @Modifying
    @Query("update Note n set n.owner = :owner where n.owner is null")
    void claimOrphans(@Param("owner") User owner);
}
