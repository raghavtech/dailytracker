package com.dailytracker.brain;

/**
 * Geometry of the brain the frontend renders. Coordinates: x = left/right
 * hemisphere, y = up, z = front. The shape roughly fills the ellipsoid
 * (0.72, 0.58, 0.95); the three.js scene uses the same frame.
 */
final class BrainLayout {

    private BrainLayout() {
    }

    static final double RX = 0.70, RY = 0.56, RZ = 0.92;

    /** Cortical anchors a region can occupy, alternating hemispheres. */
    static final double[][] SLOTS = {
            {-0.34, 0.22, 0.50},   // left frontal
            {0.34, 0.34, -0.22},   // right parietal
            {-0.50, -0.14, 0.12},  // left temporal
            {0.28, 0.08, -0.64},   // right occipital
            {0.24, -0.02, 0.78},   // right prefrontal
            {-0.34, 0.34, -0.22},  // left parietal
            {0.50, -0.14, 0.12},   // right temporal
            {-0.28, 0.08, -0.64},  // left occipital
            {0.34, 0.22, 0.50},    // right frontal
            {-0.24, -0.02, 0.78},  // left prefrontal
            {-0.22, 0.46, 0.14},   // left motor strip
            {0.22, 0.46, 0.14},    // right motor strip
    };

    /** Where new, not-yet-consolidated thoughts wait. */
    static final double[] HIPPOCAMPUS = {0, -0.14, 0.02};

    static final String[] COLORS = {
            "#7c9cff", "#ff7eb6", "#5ee6c8", "#ffb86b", "#b69cff", "#6fd3ff",
            "#ff8f70", "#a5e86a", "#f5d76e", "#e57cf0", "#4fd1a5", "#ffa8a8"
    };

    static double slotDistance(int a, int b) {
        double dx = SLOTS[a][0] - SLOTS[b][0], dy = SLOTS[a][1] - SLOTS[b][1], dz = SLOTS[a][2] - SLOTS[b][2];
        return Math.sqrt(dx * dx + dy * dy + dz * dz);
    }

    /** Deterministic pseudo-random in [-1, 1] from an id and a salt. */
    static double hash(long id, int salt) {
        long h = id * 0x9E3779B97F4A7C15L + salt * 0xC2B2AE3D27D4EB4FL;
        h ^= (h >>> 31);
        h *= 0xBF58476D1CE4E5B9L;
        h ^= (h >>> 29);
        return ((h >>> 11) / (double) (1L << 53)) * 2 - 1;
    }

    /** Places a thought in the hippocampus with a small stable jitter. */
    static void placeInHippocampus(Thought t) {
        long id = t.getId() == null ? System.nanoTime() : t.getId();
        t.setX(HIPPOCAMPUS[0] + hash(id, 1) * 0.16);
        t.setY(HIPPOCAMPUS[1] + hash(id, 2) * 0.07);
        t.setZ(HIPPOCAMPUS[2] + hash(id, 3) * 0.14);
    }

    /** Pulls a point back inside the brain envelope if it strayed outside. */
    static double[] clampInside(double x, double y, double z) {
        double e = (x * x) / (RX * RX) + (y * y) / (RY * RY) + (z * z) / (RZ * RZ);
        if (e <= 0.94) return new double[]{x, y, z};
        double s = Math.sqrt(0.94 / e);
        return new double[]{x * s, y * s, z * s};
    }
}
