package com.dailytracker.brain;

import dev.langchain4j.model.embedding.onnx.allminilml6v2q.AllMiniLmL6V2QuantizedEmbeddingModel;
import org.springframework.stereotype.Service;

/**
 * On-device sentence embeddings (quantized all-MiniLM-L6-v2, 384 dimensions). The
 * model ships inside the jar, so no text ever leaves the server for embedding.
 */
@Service
public class EmbeddingService {

    private volatile AllMiniLmL6V2QuantizedEmbeddingModel model;

    /** Unit-length embedding of the text. */
    public float[] embed(String text) {
        String input = text == null || text.isBlank() ? "(empty)" : text;
        return Vectors.normalize(model().embed(input).content().vector());
    }

    private AllMiniLmL6V2QuantizedEmbeddingModel model() {
        if (model == null) {
            synchronized (this) {
                if (model == null) model = new AllMiniLmL6V2QuantizedEmbeddingModel();
            }
        }
        return model;
    }
}
