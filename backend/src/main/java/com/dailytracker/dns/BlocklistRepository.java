package com.dailytracker.dns;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface BlocklistRepository extends JpaRepository<Blocklist, Long> {

    List<Blocklist> findAllByOrderByNameAsc();
}
