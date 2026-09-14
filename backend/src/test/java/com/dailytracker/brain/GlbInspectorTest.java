package com.dailytracker.brain;

import org.junit.jupiter.api.Test;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class GlbInspectorTest {

    @Test
    void acceptsARiggedAvatarWithVisemes() {
        List<String> nodes = new ArrayList<>(GlbInspector.BONES.stream().map(b -> "mixamorig" + b).toList());
        nodes.add("Armature");
        List<String> morphs = new ArrayList<>(GlbInspector.VISEMES);
        morphs.add("eyeBlinkLeft");
        morphs.add("eyeBlinkRight");
        GlbInspector.Report r = GlbInspector.inspect(glb(nodes, morphs, "Avaturn.me | Blender"));
        assertEquals("Avaturn.me | Blender", r.generator());
    }

    @Test
    void explainsWhatIsMissing() {
        List<String> nodes = new ArrayList<>(GlbInspector.BONES);
        nodes.add("Armature");
        IllegalArgumentException e = assertThrows(IllegalArgumentException.class,
                () -> GlbInspector.inspect(glb(nodes, List.of("viseme_aa", "eyeBlinkLeft"), "Other")));
        assertTrue(e.getMessage().contains("found 1 of 15 visemes"), e.getMessage());
        assertTrue(e.getMessage().contains("blink shapes"), e.getMessage());
    }

    @Test
    void rejectsNonGlbFiles() {
        IllegalArgumentException e = assertThrows(IllegalArgumentException.class,
                () -> GlbInspector.inspect("this is a jpeg, honest".getBytes(StandardCharsets.UTF_8)));
        assertTrue(e.getMessage().contains("isn't a .glb"));
    }

    private static byte[] glb(List<String> nodes, List<String> morphs, String generator) {
        String json = "{\"asset\":{\"version\":\"2.0\",\"generator\":\"" + generator + "\"},\"nodes\":["
                + String.join(",", nodes.stream().map(n -> "{\"name\":\"" + n + "\"}").toList())
                + "],\"meshes\":[{\"extras\":{\"targetNames\":["
                + String.join(",", morphs.stream().map(m -> "\"" + m + "\"").toList()) + "]}}]}";
        byte[] j = json.getBytes(StandardCharsets.UTF_8);
        ByteBuffer b = ByteBuffer.allocate(20 + j.length).order(ByteOrder.LITTLE_ENDIAN);
        b.putInt(0x46546C67).putInt(2).putInt(20 + j.length).putInt(j.length).putInt(0x4E4F534A).put(j);
        return b.array();
    }
}
