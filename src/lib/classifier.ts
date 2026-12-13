import * as tf from "@tensorflow/tfjs";

export const CLASSIFIER_SEQUENCE_LENGTH = 30;
export const CLASSIFIER_FEATURE_COUNT = 132;

export interface DatasetSample {
  label: string;
  mode: "static" | "motion";
  landmarksSequence: number[][];
}

export interface LivePrediction {
  label: string;
  confidence: number;
  motion: boolean;
}

function resizeSequence(sequence: number[][]): number[][] {
  if (sequence.length === 0) {
    throw new Error("A sample sequence cannot be empty.");
  }
  if (
    sequence.some(
      (frame) =>
        frame.length !== 126 &&
        frame.length !== 129 &&
        frame.length !== CLASSIFIER_FEATURE_COUNT,
    )
  ) {
    throw new Error("Every sequence frame must contain 126, 129, or 132 values.");
  }
  const featureFrames = sequence.map((frame) =>
    frame.length === CLASSIFIER_FEATURE_COUNT
      ? frame
      : [...frame, ...new Array<number>(CLASSIFIER_FEATURE_COUNT - frame.length).fill(0)],
  );
  if (featureFrames.length === CLASSIFIER_SEQUENCE_LENGTH) return featureFrames;
  if (sequence.length === 1) {
    return Array.from({ length: CLASSIFIER_SEQUENCE_LENGTH }, () => [
      ...featureFrames[0],
    ]);
  }

  return Array.from({ length: CLASSIFIER_SEQUENCE_LENGTH }, (_, index) => {
    const position =
      (index * (featureFrames.length - 1)) / (CLASSIFIER_SEQUENCE_LENGTH - 1);
    const startIndex = Math.floor(position);
    const endIndex = Math.min(featureFrames.length - 1, startIndex + 1);
    const blend = position - startIndex;
    return featureFrames[startIndex].map(
      (value, featureIndex) =>
        value * (1 - blend) +
        featureFrames[endIndex][featureIndex] * blend,
    );
  });
}

export class LandmarkClassifier {
  private model: tf.LayersModel | null = null;
  private labels: string[] = [];
  private motionLabels = new Set<string>();

  async train(samples: DatasetSample[], epochs = 40) {
    const labels = [...new Set(samples.map((sample) => sample.label))];
    if (labels.length < 2) {
      throw new Error("Collect samples from at least two different folders.");
    }

    this.motionLabels = new Set(
      samples
        .filter((sample) => sample.mode === "motion")
        .map((sample) => sample.label),
    );
    const trainingSamples = samples.filter((sample) =>
      this.motionLabels.has(sample.label)
        ? sample.mode === "motion"
        : sample.mode === "static",
    );
    this.labels = [...new Set(trainingSamples.map((sample) => sample.label))];
    if (this.labels.length < 2) {
      throw new Error("Collect samples from at least two different folders.");
    }

    const flattenedSequences = trainingSamples.map((sample) =>
      resizeSequence(sample.landmarksSequence).flat(),
    );
    const xs = tf.tensor2d(flattenedSequences);
    const ys = tf.tensor2d(
      trainingSamples.map((sample) =>
        this.labels.map((label) => (label === sample.label ? 1 : 0)),
      ),
    );

    this.model?.dispose();
    this.model = tf.sequential({
      layers: [
        tf.layers.dense({
          inputShape: [CLASSIFIER_SEQUENCE_LENGTH * CLASSIFIER_FEATURE_COUNT],
          units: 256,
          activation: "relu",
        }),
        tf.layers.dropout({ rate: 0.25 }),
        tf.layers.dense({ units: 128, activation: "relu" }),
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

    try {
      await this.model.fit(xs, ys, {
        epochs,
        batchSize: Math.min(32, trainingSamples.length),
        shuffle: true,
      });
    } finally {
      xs.dispose();
      ys.dispose();
    }
  }

  predict(sequence: number[][]): LivePrediction | null {
    if (!this.model) return null;
    const input = tf.tensor2d([resizeSequence(sequence).flat()]);
    const output = this.model.predict(input) as tf.Tensor;
    const values = output.dataSync();
    let bestIndex = 0;
    for (let index = 1; index < values.length; index += 1) {
      if (values[index] > values[bestIndex]) bestIndex = index;
    }
    input.dispose();
    output.dispose();
    const label = this.labels[bestIndex];
    return {
      label,
      confidence: values[bestIndex],
      motion: this.motionLabels.has(label),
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
