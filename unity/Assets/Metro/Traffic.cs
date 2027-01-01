using UnityEngine;
using MetroCore;

namespace Shenzhen
{
    internal sealed class Traffic
    {
        readonly Texture2D field=new(160,128,TextureFormat.RGBA32,false,true)
        {filterMode=FilterMode.Point,wrapMode=TextureWrapMode.Clamp};
        readonly Color32[] map=new Color32[160*128];
        readonly float[] values;
        readonly int[] slots;
        readonly Simulation sim;
        long last=-1;
        public Traffic(ShenzhenOpening city,Simulation sim)
        {
            this.sim=sim;
            values=new float[city.City.Roads.Length];slots=new int[values.Length];
            for(int i=0;i<slots.Length;i++)
            {
                var road=sim.Road(i);
                slots[i]=road.X+64+(road.Z+64)*160;
            }
            foreach(int i in city.Corridor)map[slots[i]].g=235;
            Shader.SetGlobalTexture("_RoadMap",field);
            Update();
        }
        public void Update()
        {
            Shader.SetGlobalFloat("_SimClock",(float)sim.TimeSeconds);
            // Minute() runs at the beginning of a tick, before the clock increments.
            long minute=(sim.Seconds-1)/60;
            if(last==minute)return;
            last=minute;
            sim.CopyCity(values);
            for(int i=0;i<slots.Length;i++)map[slots[i]].r=(byte)Mathf.RoundToInt((values[i]-1)*63.75f);
            field.SetPixels32(map);field.Apply(false,false);
        }
        public void Dispose()=>Object.Destroy(field);
    }
}
