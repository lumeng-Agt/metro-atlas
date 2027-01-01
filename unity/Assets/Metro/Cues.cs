using UnityEngine;

namespace Shenzhen
{
    // Damped resonators, rendered once at startup. No recorded assets.
    internal sealed class Cues
    {
        readonly AudioSource source;
        readonly AudioClip place,join,open,complete,chime;
        public bool Muted => source.mute;
        public Cues(GameObject host)
        {
            source=host.AddComponent<AudioSource>();
            source.playOnAwake=false;source.spatialBlend=0;source.volume=.58f;
            place=Create("落站",.18f,1,620);
            join=Create("换乘",.40f,2,760,1140);
            open=Create("通车",1.20f,3,523.25f,659.25f,783.99f);
            complete=Create("落成",1.26f,3,440,554.37f,659.25f,880);
            chime=Create("月结",.48f,2,988,1318.5f);
        }
        static AudioClip Create(string name,float duration,int kind,params float[] tones)
        {
            const int rate=44100;
            var samples=new float[(int)(duration*rate)];
            for(int i=0;i<samples.Length;i++)
            {
                for(int j=0;j<tones.Length;j++)
                {
                    float t=i/(float)rate-j*(kind==2?.085f:.043f);
                    if(t<0)continue;
                    float w=2*Mathf.PI*tones[j]*t;
                    float envelope=Mathf.Min(1,t*620)*Mathf.Exp(-t*(kind==1?33:kind==2?16:4.8f));
                    float hit=Mathf.Sin(w)+.35f*Mathf.Sin(w*(kind==1?2.73f:2.01f))*Mathf.Exp(-t*30);
                    samples[i]+=.63f*envelope*hit/tones.Length*Mathf.Clamp01((duration-i/(float)rate)*60);
                }
            }
            var clip=AudioClip.Create(name,samples.Length,1,rate,false);
            clip.SetData(samples,0);
            return clip;
        }
        public void Stop(bool transfer)=>source.PlayOneShot(transfer?join:place);
        public void Open()=>source.PlayOneShot(open);
        public void Complete()=>source.PlayOneShot(complete);
        public void Month()=>source.PlayOneShot(chime,.35f);
        public void Toggle(){source.mute=!source.mute;}
    }
}
