package com.dailytracker.contact;

import com.dailytracker.user.User;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface ContactRepository extends JpaRepository<Contact, Long> {

    List<Contact> findByOwnerOrderByNameAsc(User owner);

    @Modifying
    @Query("update Contact c set c.owner = :owner where c.owner is null")
    void claimOrphans(@Param("owner") User owner);
}
