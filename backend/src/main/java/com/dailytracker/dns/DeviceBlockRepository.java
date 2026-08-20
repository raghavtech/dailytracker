package com.dailytracker.dns;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

public interface DeviceBlockRepository extends JpaRepository<DeviceBlock, Long> {

    List<DeviceBlock> findByMac(String mac);

    List<DeviceBlock> findByBlocklistId(Long blocklistId);

    @Transactional
    void deleteByMacAndBlocklistId(String mac, Long blocklistId);

    @Transactional
    void deleteByBlocklistId(Long blocklistId);

    boolean existsByMacAndBlocklistId(String mac, Long blocklistId);
}
