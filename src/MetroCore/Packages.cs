using System;
using System.IO;
using System.Text;

namespace MetroCore
{
    public enum PackageKind : ushort { Terrain = 1, Roads, Buildings }
    public struct IndexEntry
    {
        public int Key, Count, Offset, Bytes;
    }

    // Little endian. Offsets are absolute, so clients may seek straight to one group.
    public static class Package
    {
        public const uint Magic = 0x315A534D; // MSZ1
        public const ushort Version = 1;
        public static IndexEntry[] Open(BinaryReader reader, PackageKind expected)
        {
            if (reader.ReadUInt32() != Magic || reader.ReadUInt16() != Version ||
                reader.ReadUInt16() != (ushort)expected) throw new InvalidDataException("Unknown package");
            int count = reader.ReadInt32();
            long length = reader.BaseStream.Length;
            if (count < 0 || 12L + 16L * count > length) throw new InvalidDataException("Index length");
            var entries = new IndexEntry[count];
            for (int i = 0; i < count; i++)
            {
                ref var e = ref entries[i];
                e.Key = reader.ReadInt32();
                e.Count = reader.ReadInt32();
                e.Offset = reader.ReadInt32();
                e.Bytes = reader.ReadInt32();
                if (e.Count < 0 || e.Bytes < 0 || e.Offset < 12 + 16 * count || (long)e.Offset + e.Bytes > length)
                    throw new InvalidDataException("Invalid group range");
            }
            return entries;
        }

        public static Point ReadPoint(BinaryReader reader) => new Point(reader.ReadSingle(), reader.ReadSingle());

        public static Point[][] ReadRings(BinaryReader reader)
        {
            var rings = new Point[reader.ReadInt32()][];
            for (int i = 0; i < rings.Length; i++)
            {
                var ring = new Point[reader.ReadInt32()];
                for (int j = 0; j < ring.Length; j++) ring[j] = ReadPoint(reader);
                rings[i] = ring;
            }
            return rings;
        }
    }
}
