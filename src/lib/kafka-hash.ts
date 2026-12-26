/* ------------------------------------------------------------------ *
 * The two partitioner hashes a Kafka producer really uses.
 *
 * Java client (DefaultPartitioner / BuiltInPartitioner):
 *   partition = (murmur2(keyBytes) & 0x7fffffff) % numPartitions
 *
 * librdkafka (Go confluent-kafka-go, Python, .NET, C) default
 * `partitioner=consistent_random`:
 *   partition = crc32(keyBytes) % numPartitions      (unsigned)
 *
 * Same key, different hash ⇒ often a different partition.
 * ------------------------------------------------------------------ */

const enc = new TextEncoder();

/** Kafka's murmur2 — a port of org.apache.kafka.common.utils.Utils.murmur2. Returns a signed 32-bit int. */
export function murmur2(data: Uint8Array): number {
  const length = data.length;
  const m = 0x5bd1e995;
  const r = 24;
  let h = (0x9747b28c ^ length) | 0;
  const length4 = length >> 2;

  for (let i = 0; i < length4; i++) {
    const i4 = i * 4;
    let k = (data[i4] & 0xff) | ((data[i4 + 1] & 0xff) << 8) | ((data[i4 + 2] & 0xff) << 16) | ((data[i4 + 3] & 0xff) << 24);
    k = Math.imul(k, m);
    k ^= k >>> r;
    k = Math.imul(k, m);
    h = Math.imul(h, m);
    h ^= k;
  }

  const tail = length & ~3;
  switch (length % 4) {
    case 3:
      h ^= (data[tail + 2] & 0xff) << 16;
    // falls through
    case 2:
      h ^= (data[tail + 1] & 0xff) << 8;
    // falls through
    case 1:
      h ^= data[tail] & 0xff;
      h = Math.imul(h, m);
  }

  h ^= h >>> 13;
  h = Math.imul(h, m);
  h ^= h >>> 15;
  return h | 0;
}

let table: Uint32Array | null = null;

/** Standard CRC-32 (IEEE, as zlib) — what librdkafka's rd_crc32 computes. Unsigned. */
export function crc32(data: Uint8Array): number {
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (const b of data) crc = table[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

export function javaPartition(key: string, partitions: number): number {
  return (murmur2(enc.encode(key)) & 0x7fffffff) % partitions;
}

export function librdkafkaPartition(key: string, partitions: number): number {
  return crc32(enc.encode(key)) % partitions;
}
