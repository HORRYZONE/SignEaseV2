import * as tf from "@tensorflow/tfjs";

export interface DatasetFrame {
  label: string;
  landmarks126: number[];
}

export interface LivePrediction {
  label: string;
  confidence: number;
}

export class LandmarkClassifier {
  private model: tf.LayersModel | null = null;
  private labels: string[] = [];

  async train(frames: DatasetFrame[], epochs = 40) {
    if (frames.length < 2) {
      throw new Error("Collect samples for at least two folders.");
    }

    this.labels = [...new Set(frames.map((frame) => frame.label))];
    if (this.labels.length < 2) {
      throw new Error("Collect samples for at least two different folders.");
    }

    const xs = tf.tensor2d(frames.map((frame) => frame.landmarks126));
    const ys = tf.tensor2d(
      frames.map((frame) =>
        this.labels.map((label) => (label === frame.label ? 1 : 0)),
      ),
    );

    this.model?.dispose();
    this.model = tf.sequential({
      layers: [
        tf.layers.dense({ inputShape: [126], units: 128, activation: "relu" }),
        tf.layers.dropout({ rate: 0.2 }),
        tf.layers.dense({ units: 64, activation: "relu" }),
        tf.layers.dense({
          units: this.labels.length,
          activation: "softmax",
        }),
      ],
    });

    this.model.compile({
      optimizer: tf.train.adam(0.001),
      loss: "categoricalCrossentropy",
      metrics: ["accuracy"],
    });

    await this.model.fit(xs, ys, {
      epochs,
      batchSize: Math.min(32, frames.length),
      shuffle: true,
      callbacks: {
        onEpochEnd: async (epoch, logs) => {
          if (!logs) return;
          void epoch;
        },
      },
    });
    xs.dispose();
    ys.dispose();
  }

  predict(landmarks126: number[]): LivePrediction | null {
    if (!this.model) return null;
    const input = tf.tensor2d([landmarks126]);
    const output = this.model.predict(input) as tf.Tensor;
    const values = output.dataSync();
    let bestIndex = 0;
    for (let index = 1; index < values.length; index += 1) {
      if (values[index] > values[bestIndex]) bestIndex = index;
    }
    input.dispose();
    output.dispose();
    return {
      label: this.labels[bestIndex],
      confidence: values[bestIndex],
    };
  }

  get isReady() {
    return this.model !== null;
  }

  dispose() {
    this.model?.dispose();
    this.model = null;
  }
}
