using UnityEngine;
using MetroCore;

namespace Shenzhen
{
    internal sealed class Orbit
    {
        readonly Camera camera;
        Vector3 focus,goal,velocity;
        float logHeight,goalHeight,zoomVelocity,yaw,goalYaw,turnRate,pitch,bias,pitchRate;
        bool dragging,zoomAnchor;
        Vector3 pointer,anchor;
        public float Height=>Mathf.Exp(logHeight);
        public float Yaw=>yaw;
        public float Pitch=>pitch;
        public Vector3 Focus=>focus;
        public string Scale=>Height>15000?"全市":Height>3000?"城区":Height>500?"街区":"近景";
        public Orbit(Camera camera)
        {
            this.camera=camera;
            Set(0,0,4800,-24);
        }
        static float AutoPitch(float h)
        {
            float t=Mathf.InverseLerp(Mathf.Log(120),Mathf.Log(35000),Mathf.Log(h));
            return 24+55*t;
        }
        public void Set(float x,float z,float height,float heading,float tilt=0)
        {
            focus=goal=new Vector3(x,0,z);
            yaw=goalYaw=heading;
            bias=tilt==0?0:tilt-AutoPitch(height);
            pitch=AutoPitch(height)+bias;
            logHeight=goalHeight=Mathf.Log(height);
            velocity=Vector3.zero;zoomVelocity=turnRate=pitchRate=0;
            dragging=zoomAnchor=false;
            Place();
        }
        public Geo Projection;
        public void Locate(double lon,double lat,float height=1700)
        {
            goal=Geometry.V(Projection.Project(lon,lat));
            goalHeight=Mathf.Log(height);bias=0;zoomAnchor=false;
        }
        public void Fly(float x,float z,float height)
        {
            goal=new Vector3(x,0,z);goalHeight=Mathf.Log(height);North();
        }
        public void North(){goalYaw=0;bias=0;zoomAnchor=false;}
        public Vector3 Floor(Vector3 screen)
        {
            var r=camera.ScreenPointToRay(screen);
            return r.origin+r.direction*(r.origin.y/Mathf.Max(.06f,-r.direction.y));
        }
        void Place()
        {
            float h=Height;
            var rotation=Quaternion.Euler(pitch,yaw,0);
            camera.fieldOfView=Mathf.Lerp(48,75,Mathf.InverseLerp(4000,35000,h));
            camera.nearClipPlane=Mathf.Max(1,h*.006f);
            camera.farClipPlane=Mathf.Max(28000,h*6);
            camera.transform.SetPositionAndRotation(focus-rotation*Vector3.forward*(h/Mathf.Sin(pitch*Mathf.Deg2Rad)),rotation);
        }
        public void Move(bool overUi,bool building)
        {
            float dt=Mathf.Min(Time.unscaledDeltaTime,.055f);
            var mouse=Input.mousePosition;
            if(Input.GetKeyDown(KeyCode.R))North();
            var move=new Vector3((Input.GetKey(KeyCode.D)?1:0)-(Input.GetKey(KeyCode.A)?1:0),0,
                (Input.GetKey(KeyCode.W)?1:0)-(Input.GetKey(KeyCode.S)?1:0));
            if(move!=Vector3.zero)
            {
                bool fast=Input.GetKey(KeyCode.LeftShift)||Input.GetKey(KeyCode.RightShift);
                goal+=Quaternion.Euler(0,yaw,0)*move.normalized*(Height*dt*(fast?2.1f:.69f));
                zoomAnchor=false;
            }
            float wheel=overUi?0:Input.mouseScrollDelta.y;
            if(wheel!=0)
            {
                pointer=mouse;anchor=Floor(pointer);zoomAnchor=true;
                goalHeight=Mathf.Clamp(goalHeight-wheel*.194f,Mathf.Log(120),Mathf.Log(35000));
            }
            if(!overUi&&!building&&Input.GetMouseButtonDown(0)){dragging=true;pointer=mouse;zoomAnchor=false;}
            if(building||Input.GetMouseButtonUp(0)) dragging=false;
            if(dragging)
            {
                goal+=Floor(pointer)-Floor(mouse);
                pointer=mouse;
            }
            if(Input.GetMouseButton(1)&&!overUi&&!building)
            {
                zoomAnchor=false;
                goalYaw+=Input.GetAxisRaw("Mouse X")*3.5f;
                bias=Mathf.Clamp(bias-Input.GetAxisRaw("Mouse Y")*2.3f,19-AutoPitch(Height),87-AutoPitch(Height));
            }
            goal.x=Mathf.Clamp(goal.x,-49000,75500);goal.z=Mathf.Clamp(goal.z,-29500,53000);
            logHeight=Mathf.SmoothDamp(logHeight,goalHeight,ref zoomVelocity,.144f,100,dt);
            yaw=Mathf.SmoothDampAngle(yaw,goalYaw,ref turnRate,.11f,1000,dt);
            pitch=Mathf.SmoothDamp(pitch,Mathf.Clamp(AutoPitch(Height)+bias,19,87),ref pitchRate,.14f,500,dt);
            focus=Vector3.SmoothDamp(focus,goal,ref velocity,dragging?.05f:.2f,120000,dt);
            Place();
            if(zoomAnchor)
            {
                var delta=anchor-Floor(pointer);
                delta.y=0;
                focus+=delta;goal=focus;velocity=Vector3.zero;Place();
                if(Mathf.Abs(goalHeight-logHeight)<.00008f && Mathf.Abs(pitchRate)<.06f) zoomAnchor=false;
            }
        }
    }
}
