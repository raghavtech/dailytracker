package com.dailytracker.brain;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Checks that a GLB can be a talking face: a Mixamo-style humanoid rig (what the
 * avatar engine poses), the 15 Oculus visemes (lip-sync) and blink shapes. Reads only
 * the JSON chunk, so it's fast even for large files.
 */
final class GlbInspector {

    /** Every bone the avatar engine's poses touch (after it strips a "mixamorig" prefix). */
    static final List<String> BONES = List.of("Hips", "Spine", "Spine1", "Spine2", "Neck", "Head", "LeftEye", "RightEye",
            "LeftShoulder", "LeftArm", "LeftForeArm", "LeftHand", "RightShoulder", "RightArm", "RightForeArm", "RightHand",
            "LeftHandThumb1", "LeftHandIndex1", "LeftHandMiddle1", "LeftHandRing1", "LeftHandPinky1",
            "RightHandThumb1", "RightHandIndex1", "RightHandMiddle1", "RightHandRing1", "RightHandPinky1",
            "LeftUpLeg", "LeftLeg", "LeftFoot", "LeftToeBase", "RightUpLeg", "RightLeg", "RightFoot", "RightToeBase");

    static final List<String> VISEMES = List.of("viseme_sil", "viseme_PP", "viseme_FF", "viseme_TH", "viseme_DD", "viseme_kk",
            "viseme_CH", "viseme_SS", "viseme_nn", "viseme_RR", "viseme_aa", "viseme_E", "viseme_I", "viseme_O", "viseme_U");

    record Report(String generator, int morphTargets) {
    }

    private GlbInspector() {
    }

    /** Returns what it found, or throws IllegalArgumentException explaining what's missing. */
    static Report inspect(byte[] glb) {
        if (glb.length < 20) throw new IllegalArgumentException("That file is too small to be a 3D avatar.");
        ByteBuffer buf = ByteBuffer.wrap(glb).order(ByteOrder.LITTLE_ENDIAN);
        if (buf.getInt(0) != 0x46546C67) {
            throw new IllegalArgumentException("That isn't a .glb file. Export the avatar as GLB (binary glTF).");
        }
        int jsonLength = buf.getInt(12);
        if (buf.getInt(16) != 0x4E4F534A || jsonLength <= 0 || 20L + jsonLength > glb.length) {
            throw new IllegalArgumentException("The .glb file looks damaged.");
        }
        JsonNode root;
        try {
            root = new ObjectMapper().readTree(new String(glb, 20, jsonLength, StandardCharsets.UTF_8));
        } catch (Exception e) {
            throw new IllegalArgumentException("The .glb file looks damaged.");
        }
        for (JsonNode ext : root.path("extensionsRequired")) {
            if ("KHR_draco_mesh_compression".equals(ext.asText())) {
                throw new IllegalArgumentException("This avatar uses Draco compression, which isn't supported. Export it without Draco.");
            }
        }

        Set<String> nodes = new HashSet<>();
        root.path("nodes").forEach(n -> nodes.add(n.path("name").asText().replace("mixamorig", "")));
        Set<String> morphs = new HashSet<>();
        root.path("meshes").forEach(m -> {
            m.path("extras").path("targetNames").forEach(t -> morphs.add(t.asText()));
            m.path("primitives").forEach(p -> p.path("extras").path("targetNames").forEach(t -> morphs.add(t.asText())));
        });

        List<String> problems = new ArrayList<>();
        if (!nodes.contains("Armature")) problems.add("a root object named \"Armature\"");
        List<String> missingBones = BONES.stream().filter(b -> !nodes.contains(b)).toList();
        if (!missingBones.isEmpty()) {
            problems.add("a full humanoid skeleton (missing " + String.join(", ", missingBones.stream().limit(5).toList())
                    + (missingBones.size() > 5 ? " and " + (missingBones.size() - 5) + " more" : "") + ")");
        }
        long visemes = VISEMES.stream().filter(morphs::contains).count();
        if (visemes < VISEMES.size()) {
            problems.add("lip-sync mouth shapes (found " + visemes + " of 15 visemes — with Avaturn, export a Type 2 avatar)");
        }
        if (!morphs.contains("eyeBlinkLeft") || !morphs.contains("eyeBlinkRight")) problems.add("blink shapes (eyeBlinkLeft/Right)");
        if (!problems.isEmpty()) {
            throw new IllegalArgumentException("This avatar can't talk yet — it needs " + String.join("; ", problems) + ".");
        }
        return new Report(root.path("asset").path("generator").asText(""), morphs.size());
    }
}
