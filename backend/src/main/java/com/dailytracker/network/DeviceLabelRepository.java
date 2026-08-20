package com.dailytracker.network;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface DeviceLabelRepository extends JpaRepository<DeviceLabel, Long> {

    Optional<DeviceLabel> findByMac(String mac);

    List<DeviceLabel> findAll();
}
