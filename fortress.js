// Orthographic low-poly renderer. World coordinates are x, height, z.
(() => {
    const canvas = document.getElementById('fortress-view');
    const ctx = canvas.getContext('2d');
    const surface = document.getElementById('atlas-surface');
    let gpu;
    try { gpu = createAtlasRenderer(surface); } catch (error) { console.warn(error.message); }
    surface.hidden = !gpu;
    surface.addEventListener('webglcontextlost', event => {
        event.preventDefault();
        gpu = null;
        surface.hidden = true;
    });
    surface.addEventListener('webglcontextrestored', () => {
        try { gpu = createAtlasRenderer(surface); surface.hidden = !gpu; } catch (_) {}
    });
    // Высоты сцены отсчитываются от крепости. Под ней остаётся единая плоскость долины.
    const ISLAND_LIFT = 1.9;
    const WATERFALL_DROP = 7.35 + ISLAND_LIFT;
    const LANE_START = -22, LANE_END = 36;
    let kind = 0, cachedExtent = 0, cachedFront = 0;
    let villageClearance;
    const fallbackCache=new Map();
    let zoom=1,panX=0,panY=0,drag;
    function constrainPan(){
        const dx=width*(zoom-1)*.5||0, dy=height*(zoom-1)*.45||0;
        panX=Math.max(-dx,Math.min(dx,panX));
        panY=Math.max(-dy,Math.min(dy,panY));
    }
    function changeZoom(next){
        const factor=next/zoom;
        panX*=factor;
        panY*=factor;
        zoom=next;
        constrainPan();
        document.getElementById('zoom-value').textContent=Math.round(next*100)+'%';
    }
    document.getElementById('closer').onclick=()=>changeZoom(Math.min(2.5,zoom+.25));
    document.getElementById('farther').onclick=()=>changeZoom(Math.max(1,zoom-.25));
    document.getElementById('zoom-home').onclick=()=>{panX=panY=0;changeZoom(1);};
    const landscape=document.getElementById('scene');
    landscape.onpointerdown=e=>{
        if(zoom===1)return;
        drag={id:e.pointerId,x:e.clientX,y:e.clientY};landscape.setPointerCapture(e.pointerId);
    };
    landscape.onpointermove=e=>{
        if(drag?.id!==e.pointerId)return;
        panX+=e.clientX-drag.x; panY+=e.clientY-drag.y;
        constrainPan();
        drag.x=e.clientX;drag.y=e.clientY;
    };
    landscape.onpointerup=landscape.onpointercancel=()=>{drag=null;};
    function cached(key, build) {
        if (gpu?.has(key)) return;
        if(!gpu){
            const phase=Math.round(night*3),entry=fallbackCache.get(key);
            if(entry?.phase===phase){for(const polygon of entry.polygons)faces.push({...polygon});return;}
            const start=faces.length;
            build();
            fallbackCache.set(key,{phase,polygons:faces.slice(start).map(p=>({...p}))});
            return;
        }
        const start = faces.length;
        build();
        if (gpu) gpu.cache(key, faces.splice(start));
    }
    const dock = document.querySelector('.dock');
    if (!ctx) return;
    const tau = Math.PI * 2;
    const faces = [];
    let scale, width, height, time, night, originY, valleyFloor;
    let seed = 19;
    let warmth=0, actorAlpha=1;
    let skyAngle=Math.PI*.43, skyGoal=skyAngle, lastSkyTime, wasNight=false;
    function blend(a,b,t) {
        const channel=k=>Math.round(((a>>k)&255)*(1-t)+((b>>k)&255)*t);
        return (channel(16)<<16)|(channel(8)<<8)|channel(0);
    }
    function hex(color) { return '#'+color.toString(16).padStart(6,'0'); }
    function random() {
        seed = (1664525 * seed + 1013904223) >>> 0;
        return seed / 4294967296;
    }
    const stars = Array.from({length: 82}, () => [random(), random() * .7, random() + .4]);
    const noise = Array.from({length: 64}, () => random());
    // Each ellipse fits a continuous walkable surface. Narrow loops turn sentries at the towers.
    const patrols = [
        {x:0, z:0, y:.02, rx:3.48, rz:2.91, speed:.24},
        {x:4.43, z:0, y:2.2, rx:.19, rz:2.48, speed:.34},
        {x:0, z:6.15, y:.20, rx:3.9, rz:.64, speed:.25},
        {x:0, z:-3.45, y:2.4, rx:3.36, rz:.17, speed:.29},
        {x:-4.43, z:0, y:2.2, rx:.19, rz:2.48, speed:.31}
    ];
    let modelPose;
    function project([x,y,z]) {
        return [width * .5 + panX + (.82*x - .57*z)*scale, originY + (.24*x + .35*z - .91*y)*scale];
    }
    function face(vertices, color, light = 1, glow = false) {
        if (modelPose) {
            const {x,y,z,cos,sin} = modelPose;
            vertices = vertices.map(([u,v,w]) => [x+u*cos+w*sin, y+v, z-u*sin+w*cos]);
        }
        const depth = vertices.reduce((d,[x,y,z]) => d + .52*x + .42*y + .75*z, 0) / vertices.length;
        // Ориентируем геометрическую нормаль независимо от порядка обхода старых моделей.
        const [a,b,c]=vertices;
        const ux=b[0]-a[0],uy=b[1]-a[1],uz=b[2]-a[2];
        const vx=c[0]-a[0],vy=c[1]-a[1],vz=c[2]-a[2];
        let nx=uy*vz-uz*vy, ny=uz*vx-ux*vz, nz=ux*vy-uy*vx;
        const sign=nx*.519+ny*.424+nz*.746<0?-1:1;
        const length=(Math.hypot(nx,ny,nz)||1)*sign;
        nx/=length; ny/=length; nz/=length;
        const rgb=[16,8,0].map(shift=>((color>>shift)&255)*light/255);
        const polygon={vertices,depth,alpha:actorAlpha,kind,r:rgb[0],g:rgb[1],b:rgb[2],
            glow:Number(glow),normal:[nx,ny,nz]};
        if (!gpu) {
            const tint=glow?1:(.86+.18*Math.max(0,-.55*nx+.78*ny+.28*nz))*(1-night*.40);
            polygon.fill='rgb('+rgb.map((channel,i)=>Math.round(channel*255*tint+(i===2?night*10:0))).join(',')+')';
        }
        faces.push(polygon);

    }
    function ring(x,y,z,r,n,aspect=1,angle=0) {
        return Array.from({length:n}, (_,i) => [x + Math.cos(i*tau/n+angle)*r,y,z+Math.sin(i*tau/n+angle)*r*aspect]);
    }
    function solid(base, top, color, glowing=false, cap=true) {
        for(let i=0;i<base.length;i++) {
            const j=(i+1)%base.length;
            const dx=base[j][0]-base[i][0], dz=base[j][2]-base[i][2];
            if (.57*dz-.82*dx < 0 && top[i][1] === base[i][1]) continue;
            face([base[i],base[j],top[j],top[i]],color,.79+(dz*.1+dx*.18)/(Math.hypot(dx,dz)||1),glowing);
        }
        if(cap)face(top,color,1.09,glowing);
    }
    function column(x,y,z,r,h,topR,color,n=8,aspect=1,glow=false) {
        solid(ring(x,y,z,r,n,aspect),ring(x,y+h,z,topR,n,aspect),color,glow);
    }
    function box(x,y,z,w,h,d,c) {
        const base=[[x-w/2,y,z-d/2],[x+w/2,y,z-d/2],[x+w/2,y,z+d/2],[x-w/2,y,z+d/2]];
        solid(base,base.map(([a,b,c])=>[a,b+h,c]),c);
    }
    function pine(x,y,z,r) {
        column(x,y,z,.19,1,.16,0x64463f,5);
        const tone=[0x244f4c,0x2e655b,0x407b66,0x5c9478];
        for(let k=0;k<4;k++){
            const radius=r*(1-k*.21), level=y+.35+k*r*.48,angle=k*.72+x;
            const base=ring(x,level,z,radius,12,1,angle);
            for(let i=0;i<base.length;i++){
                const v=base[i],s=i%2?.76:1;
                v[0]=x+(v[0]-x)*s;v[2]=z+(v[2]-z)*s;v[1]+=(i%2?.12:-.08)*r;
            }
            const neck=ring(x,level+radius*.42,z,radius*.66,12,1,angle);
            for(let i=0;i<base.length;i++){
                const j=(i+1)%base.length;
                face([base[i],base[j],neck[j],neck[i]],tone[k],.92);
                face([neck[i],neck[j],[x,level+radius*1.5,z]],tone[k],1.04);
            }
        }
    }
    function canopy(x,y,z,rx,ry,rz,color){
        const slices=12,rings=7,points=[],normals=[];
        for(let j=0;j<=rings;j++){
            const lat=(j/rings-.5)*Math.PI;
            for(let i=0;i<slices;i++){
                const a=tau*i/slices, nx=Math.cos(lat)*Math.cos(a),ny=Math.sin(lat),nz=Math.cos(lat)*Math.sin(a);
                points.push([x+nx*rx,y+ny*ry,z+nz*rz]);normals.push([nx,ny,nz]);
            }
        }
        for(let j=0;j<rings;j++)for(let i=0;i<slices;i++){
            const k=(i+1)%slices,ids=[j*slices+i,j*slices+k,(j+1)*slices+k,(j+1)*slices+i];
            face(ids.map(v=>points[v]),color,.96+.04*j/rings);
            faces[faces.length-1].normals=ids.map(v=>normals[v]);
        }
    }
    function orchardTree(x,y,z,size,autumn){
        column(x,y,z,.13*size,1.12*size,.095*size,0x766453,8);
        for(let i=0;i<4;i++){
            const a=i*2.40+x*.7,dx=Math.cos(a)*size*.55,dz=Math.sin(a)*size*.42;
            rod([x,y+.64*size,z],[x+dx,y+(1.36+i*.075)*size,z+dz],.065*size,0x786653);
            canopy(x+dx,y+(1.5+i*.11)*size,z+dz,.69*size,.56*size,.65*size,
                autumn?[0xb88b52,0xcb9b5f,0xdfaf69,0xd6a65e][i]:[0x638260,0x858f66,0x749362,0x9aaa78][i]);
        }
    }
    function tower(x,z) {
        kind=3;
        column(x,0,z,1.65,.55,1.45,0x5e657c);
        column(x,.55,z,1.4,3,1.23,0xabb0b7,20);
        column(x,1.04,z,1.43,.13,1.42,0x73798f);
        column(x,3.28,z,1.39,.16,1.50,0xc3b7af);
        column(x,3.55,z,1.57,.5,1.54,0xbab1b1);
        kind=4;
        column(x,4.05,z,1.58,2,.025,0x456783,16);
        kind=3;
        for(let i=0;i<12;i++){
            const a=i*tau/12;
            column(x+1.40*Math.cos(a),3.88,z+1.40*Math.sin(a),.135,.27,.14,0xcfc5ad,6);
        }
        box(x,5.9,z,.08,1.25,.08,0xeac58a);
        face([[x,7.15,z],[x+1.38,6.84,z+.12*Math.sin(time*2)],[x,6.5,z]],0xc65651);
        box(x,1.9,z+1.28,.48,.92,.11,0x4c4b61);
        box(x,2,z+1.35,.24,.67,.06,0xffbc65);
        face([[x+1.34,3.19,z-.34],[x+1.34,3.19,z+.34],[x+1.43,1.88,z+.28],[x+1.44,1.64,z],[x+1.43,1.88,z-.28]],0xaa5258);
        face([[x+1.45,2.83,z],[x+1.45,2.58,z+.14],[x+1.45,2.32,z],[x+1.45,2.58,z-.14]],0xf3ca78);
    }
    function patrolPosition(index) {
        const route = patrols[index % patrols.length];
        const phase = time*route.speed + Math.floor(index/patrols.length)*2.4 + index%patrols.length;
        const dx = -route.rx*Math.sin(phase), dz = route.rz*Math.cos(phase);
        const speed = Math.hypot(dx,dz);
        return {x:route.x+route.rx*Math.cos(phase), z:route.z+route.rz*Math.sin(phase),
            y:route.y, sin:dx/speed, cos:dz/speed, speed, archer:route.y>1};
    }
    // Two crossed ribbons keep slender equipment visible from either direction.
    function rod(a,b,width,color) {
        for (const axis of [0,2]) {
            const l=a.slice(), r=a.slice(), tip=b.slice(), end=b.slice();
            l[axis]-=width; r[axis]+=width; tip[axis]+=width; end[axis]-=width;
            face([l,r,tip,end],color);
        }
    }
    function bow(draw,bob) {
        const grip=[-.21,.97+bob,.53];
        const nock=[-.21,.99+bob,.26-.41*draw];
        for (const sign of [-1,1]) {
            const elbow=[-.21,grip[1]+sign*.44,.45];
            const tip=[-.21,grip[1]+sign*.69,.24];
            rod(grip,elbow,.043,0xc99863);
            rod(elbow,tip,.030,0xb18159);
            rod(tip,nock,.011,0xf5dfb1);
        }
        rod([-.30,1.03+bob,0],grip,.072,0x79976c);
        rod([.27,1.04+bob,0],nock,.069,0x79976c);
        rod(nock,[-.21,1+bob,.78-.41*draw],.019,0xbca57b);
        column(.23,.57+bob,-.24,.14,.58,.14,0x795238,6);
        for (let i=0;i<3;i++) box(.15+i*.063,1.11+bob,-.24,.035,.23+i*.045,.04,0xe7d7b3);
    }
    function guard(index, attackers, post) {
        const {speed,archer} = post;
        const stride = reduceMotion ? 0 : Math.sin(time*5.4+index*2)*Math.min(1,speed*.65);
        modelPose = {...post};
        const target = attackers[index % (attackers.length || 1)];
        let strike = 0, draw = 0;
        if (target) {
            const dx = target.x-modelPose.x, dz = target.z-modelPose.z;
            const distance = Math.hypot(dx,dz) || 1;
            modelPose.sin = dx/distance;
            modelPose.cos = dz/distance;
            const cycle = (target.age/900 + index*.37) % 1;
            strike = Math.max(0,Math.sin(cycle*tau));
            draw = cycle < .28 ? cycle/.28 : 0;
            if (!archer && distance < 2.8 && target.y < 1) {
                modelPose.x += modelPose.sin*strike*.48;
                modelPose.z += modelPose.cos*strike*.48;
            } else if (archer && cycle > .28 && cycle < .75) {
                const t = (cycle-.28)/.47;
                const h = target.y+.85-modelPose.y;
                const arc = t*(1-t)*3;
                const head = [-.21*(1-t),1+(h-1)*t+arc,.53+(distance-.53)*t];
                face([head,[head[0]-.045,head[1]+.05,head[2]-.67],[head[0]+.045,head[1]-.03,head[2]-.67]],0xf1c593);
            }
        }
        const bob = .045*Math.abs(stride);
        for (const side of [-1,1]) {
            const step = side*stride;
            box(side*.135,.10+.08*Math.max(0,step),step*.17,.17,.48,.19,0x475366);
            box(side*.135,.025+.08*Math.max(0,step),step*.21+.045,.20,.17,.30,0x4d392f);
        }
        column(0,.51+bob,0,.32,.51,.34,0x365878,6,.78);
        column(0,.73+bob,0,.34,.09,.34,0xaf864d,6,.81);
        column(0,.90+bob,0,.36,.28,.27,archer?0x637f55:0x91a5b6,6,.8);
        box(0,.79+bob,.246,.15,.26,.035,0xc46954);
        column(0,1.17+bob,0,.225,.24,.215,0xe1b487,7);
        if (archer) {
            column(0,1.36+bob,0,.29,.30,.055,0x526e45,7);
            bow(draw,bob);
            modelPose=null;
            return;
        }
        column(0,1.35+bob,0,.28,.25,.10,0xb7cad0,8);
        box(0,1.26+bob,.212,.065,.19,.065,0x8297a5);
        face([[-.05,1.57+bob,0],[0,1.78+bob,-.04],[0,1.62+bob,-.35],[.06,1.55+bob,-.12]],0xb95952);
        const arm = .07*stride;
        column(.34,.92+bob,arm,.14,.17,.11,0xa6b6bd,5);
        if (target) {
            const reach = .83+strike*.75;
            face([[.34,.83,-.32],[.41,.86,-.32],[.39,1.13,reach],[.34,1.11,reach]],0xbc945e);
            face([[.29,1.10,reach],[.46,1.12,reach],[.37,1.18,reach+.38]],0xe6e9db);
        } else {
            box(.37,.18+bob,arm,.055,1.55,.055,0x9e7b56);
            column(.37,1.73+bob,arm,.09,.27,.005,0xdae3df,4);
        }
        const shield = [[-.51,1.11,.19],[-.16,1.11,.25],[-.17,.78,.26],[-.33,.58,.24],[-.50,.77,.19]];
        face(shield.map(([x,y,z])=>[x,y+bob,z-arm]),0xc9a46c);
        face(shield.map(([x,y,z])=>[-.34+(x+.34)*.79,.88+(y-.88)*.77+bob,z-arm+.015]),0x385e77);
        modelPose = null;
    }
    function cottage(w,d,floors,index,use) {
        const h=.85*floors, roof=[0x99574a,0x776975,0xb07454,0x776e62][index%4];
        box(0,-.11,0,w*2,h+.11,d*2,use==='smith'?0x998f83:use==='stable'?0xa78460:0xd8c7a7);
        const ridge=h+.59*w/.7;
        const roofFaces=[];
        for(const side of [-1,1]) {
            kind=4;
            const edge=side*(w+.15);
            face([[edge,h,-d-.12],[edge,h,d+.12],[0,ridge,d+.12],[0,ridge,-d-.12]],roof,1+side*.12);
            roofFaces.push(faces[faces.length-1]);
            kind=0;
            face([[-w,h,side*d],[w,h,side*d],[0,ridge,side*d]],0xc9b594);
        }
        // Резервный Canvas рисует скаты поверх фронтона по глубине дома.
        if(!gpu) for(const roofFace of roofFaces)roofFace.depth+=.65;
        // Break up the roof planes with overlapping courses and a capped flue.
        for(const side of [-1,1]) for(const t of [.32,.68]) {
            const rx=side*(w+.15)*t, ry=ridge+(h-ridge)*t+.014;
            face([[rx,ry,-d-.12],[rx,ry,d+.12],[rx+.031*side,ry-.012,d+.12],
                [rx+.031*side,ry-.012,-d-.12]],blend(roof,0xe8cfac,.18));
        }
        if(index%3!==1 && !use) {
            box(-w*.45,h+.15,-d*.40,.22,.64,.24,0x937969);
            box(-w*.45,h+.75,-d*.40,.28,.10,.30,0x705d57);
        }
        const timber=0x795f4c;
        for(const sx of [-1,1]) for(const sz of [-1,1])
            box(sx*(w-.026),.02,sz*(d-.026),.088,h,.088,timber);
        for(const sz of [-1,1]) {
            const fz=sz*(d+.013);
            face([[-w,h,fz],[w,h,fz],[w,h-.062,fz],[-w,h-.062,fz]],timber);
            face([[-.035,h,fz],[.035,h,fz],[.035,ridge-.035,fz],[-.035,ridge-.035,fz]],timber);
        }
        box(0,0,d+.012,use==='stable'?w*1.35:.29,.62,.035,0x655044);
        if(floors===2) box(0,.79,0,2*w+.04,.11,2*d+.04,0x806753);
        for(let level=0;level<floors;level++) {
            for(const side of [-1,1]) {
                for(const z of [-d*.48,d*.48]) {
                    const wy=level*.85+.30, wx=side*(w+.025);
                    face([[wx,wy,z-.18],[wx,wy+.31,z-.18],[wx,wy+.31,z+.18],[wx,wy,z+.18]],0x675648);
                    face([[wx+side*.012,wy+.04,z-.087],[wx+side*.012,wy+.27,z-.087],
                        [wx+side*.012,wy+.27,z+.087],[wx+side*.012,wy+.04,z+.087]],
                        gpu?0xffce85:blend(0xa6b6ab,0xffc167,night),1,true);
                }
                for(const sz of [-1,1]) {
                    const fz=sz*(d+.02), xc=side*w*.6, wy=level*.85+.33;
                    face([[xc-.09,wy,fz],[xc+.09,wy,fz],[xc+.09,wy+.22,fz],[xc-.09,wy+.22,fz]],
                        gpu?0xe9bc80:blend(0x858c80,0xffcc78,night),1,true);
                }
            }
        }
    }
    function smithy(w) {
        // Open furnace and chimney beside the workshop.
        box(w+.53,0,.20,.92,.81,.83,0x7d7872);
        box(w+.53,.13,.63,.62,.50,.04,0x463936);
        column(w+.53,.14,.67,.22,.34+.08*Math.sin(time*5),.04,0xffac43,6,1,true);
        box(w+.54,.80,.13,.45,1.52,.49,0x896f63);
        box(w+.54,2.24,.13,.54,.13,.57,0x625657);
        for(let i=0;i<(gpu?0:4);i++) {
            const t=(time*.31+i/4)%1;
            actorAlpha=.45*(1-t);
            column(w+.54+.44*t,2.40+t*1.25,.13,.12+.24*t,.19,.11+.20*t,0xb4aba3,6);
        }
        actorAlpha=1;
        box(w+.13,0,1.48,.37,.31,.37,0x76513e);
        box(w+.13,.31,1.48,.66,.16,.27,0x58616b);
        face([[w+.45,.47,1.35],[w+.45,.47,1.61],[w+.75,.46,1.48]],0x8a9098);
    }
    function paddock(w,d) {
        const left=-w-2.55,right=-w-.10;
        for(const x of [left,right]) {
            for(const z of [-d,0,d]) box(x,0,z,.10,.79,.10,0x735a40);
            for(const y of [.27,.57]) box(x,y,0,.07,.085,2*d,0xb29568);
        }
        for(const z of [-d,d]) for(const y of [.27,.57])
            box((left+right)/2,y,z,right-left,.085,.07,0xb29568);
        for(const [x,z,coat] of [[left+.71,-.45,0x896049],[right-.62,.42,0xab8768]]) {
            box(x,.38,z,.30,.35,.72,coat);
            for(const side of [-1,1]) for(const end of [-1,1])
                box(x+.10*side,0,z+.24*end,.07,.44,.08,0x59483c);
            box(x,.61,z+.29,.18,.34,.21,coat);
            box(x,.86,z+.40,.19,.17,.35,coat);
            box(x,.55,z-.39,.12,.24,.11,0x59483c);
        }
    }
    function valley([x,y,z]) {
        // Orient the valley across the view. u follows the river; v crosses it.
        function point(u,v,h) {
            const bend=2.7*Math.sin(u*.14)+1.15*Math.sin(u*.29);
            const cross=v+bend;
            return [x+.82*u+.57*cross,y+h,z-.57*u+.82*cross];
        }
        const first=faces.length;
        const extent=Math.ceil(width*zoom/(2*scale))+22;
        const frontExtent=Math.max(80,16*Math.ceil((height*zoom/scale+12)/(.35*16)));
        if(extent!==cachedExtent){
            gpu?.invalidate('highlands'); fallbackCache.delete('highlands');
        }
        if(extent!==cachedExtent || frontExtent!==cachedFront){
            gpu?.invalidate('meadows'); fallbackCache.delete('meadows');
            cachedExtent=extent; cachedFront=frontExtent;
        }
        const stripes=[
            [-19,2.5,0x718a78],[-14,2.0,0x78937a],[-10,1.05,0x84987c],[-7,.84,0x859975],[-5,.68,0x899b72],
            [-2.4,.22,0xb5ad81],[-1.8,.04,0x92b7a5],[-1.35,0,0x6caaad],
            [-.6,0,0x508e9e],[.75,0,0x67a6ab],[1.5,.02,0x98b8a8],
            [2.0,.12,0xc1b491],[2.7,.33,0x96a278],[6,.65,0x80976f],[10,1.05,0x7c9472],[15,2.1,0x718a70],[22,2.8,0x6f8671],[40,3.2,0x758b78],[80,3.4,0x809181]
        ];
        if(frontExtent>80)stripes.push([frontExtent,3.4,0x809181]);
        function terrain(u,[v,h]) {
            const bank=Math.min(1,Math.abs(v)/7);
            const spread=1+.09*Math.sin(.23*u)+.055*Math.sin(.46*u);
            const hills=bank*bank*(.55*Math.sin(u*.31+v*.38)+.45*Math.sin(u*.16-v*.31)+.22*Math.cos(u*.53+v*.42));
            return point(u,v*spread,h+hills*(.12+.88*Math.min(1,Math.max(0,(Math.abs(v)-10)/8))));
        }
        // Sample the same bank profile for paths, foundations and riverbank props.
        function ground(u,v) {
            const j=stripes.findIndex(strip=>strip[0]>=v);
            if(j<=0) return terrain(u,[v,stripes[j===0?0:stripes.length-1][1]]);
            const [v0,h0]=stripes[j-1],[v1,h1]=stripes[j];
            return terrain(u,[v,h0+(h1-h0)*(v-v0)/(v1-v0)]);
        }
        cached('meadows',()=>{
        const du=1;
        const normals=new Map();
        function groundNormal(u,v){
            const key=u+','+v;
            if(normals.has(key))return normals.get(key);
            const a=ground(u-.14,v),b=ground(u+.14,v),c=ground(u,v-.14),d=ground(u,v+.14);
            const A=b.map((n,i)=>n-a[i]),B=d.map((n,i)=>n-c[i]);
            const n=[B[1]*A[2]-B[2]*A[1],B[2]*A[0]-B[0]*A[2],B[0]*A[1]-B[1]*A[0]];
            const len=Math.hypot(...n)||1;const normal=n.map(x=>x/len);
            normals.set(key,normal);return normal;
        }
        for(let u=-extent;u<extent;u+=du) {
            for(let j=1;j<stripes.length;j++) {
                const a=stripes[j-1],b=stripes[j];
                const stepLength=a[0]>=80?16:Math.abs(a[0])<17?1:3;
                const steps=Math.max(1,Math.ceil((b[0]-a[0])/stepLength));
                for(let k=0;k<steps;k++) {
                    const sample=t=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
                    const lo=sample(k/steps), hi=sample((k+1)/steps);
                    const p0=terrain(u,lo), p1=terrain(u+du,lo), p2=terrain(u+du,hi), p3=terrain(u,hi);
                    const color=blend(a[2],b[2],(k+.5)/steps);
                    kind=Math.abs((lo[0]+hi[0])*.5)<1.7?5:1;
                    face([p0,p1,p2,p3],color,1);
                    if(gpu){
                        const lower=blend(a[2],b[2],k/steps),upper=blend(a[2],b[2],(k+1)/steps);
                        faces[faces.length-1].colors=[lower,lower,upper,upper];
                    }
                    if(gpu)faces[faces.length-1].normals=[groundNormal(u,lo[0]),groundNormal(u+du,lo[0]),
                        groundNormal(u+du,hi[0]),groundNormal(u,hi[0])];
                }
            }
        }
        kind=0;
        for(let i=first;i<faces.length;i++) faces[i].depth-=40;
        });
        for (let i=0;i<64;i++) {
            const u=(i*1.9+time*.65)%100-50;
            const v=(noise[i]-.5)*2.4;
            face([point(u,v,.04),point(u+.77,v+.04,.04),point(u+.25,v+.10,.04)],0xa7d1ca);
        }
        for (let i=0;i<115;i++) {
            const u=(i%48-24)*1.3+noise[i%64];
            const v=(i%2?1:-1)*(3.1+noise[(i*7)%64]*10);
            const [tx,ty,tz]=terrain(u,[v,.69]);
            face(ring(tx,ty+.04,tz,.17+noise[i%64]*.36,5,.42),i%4===0?0xaab399:0x768f71);
        }
        // Keep grass polygons behind the streets and buildings on the valley floor.
        for(let i=first;i<faces.length;i++) faces[i].depth-=80;
        cached('highlands',()=>{
            const firstSlope=faces.length;
            // В том же базисе, что и долина. Нулевой ряд точно повторяет дальний край луга.
            const ranges=[
                {end:4.0, spacing:12, height:1.9, bed:1.15, shade:0x4c7268, sun:0x95a48a},
                {end:7.7, spacing:17, height:3.5, bed:1.05, shade:0x527482, sun:0x98aa9f},
                {end:12.5,spacing:15, height:5.9, bed:.45,  shade:0x698394, sun:0xb9b4a9},
                {end:17.0,spacing:25, height:5.3, bed:-2.4, shade:0x94a7b7, sun:0xcdc9c1}
            ];
            const sat=x=>Math.max(0,Math.min(1,x));
            const ease=x=>{const t=sat(x);return t*t*(3-2*t);};
            const hash=n=>{const a=Math.sin(n*127.1+311.7)*43758.5453;return a-Math.floor(a);};
            function variation(x){
                const i=Math.floor(x);
                return hash(i)+(hash(i+1)-hash(i))*ease(x-i);
            }
            function summit(u,layer){
                const {spacing}=ranges[layer],cell=Math.floor(u/spacing);
                let crest=0;
                for(let i=cell-1;i<=cell+1;i++){
                    const seed=i+19*layer;
                    const center=(i+.20+.60*hash(seed+8))*spacing,delta=(u-center)/spacing;
                    const flank=Math.abs(delta)*(delta<0?1.65+.65*hash(seed+9):2.0+.8*hash(seed+15));
                    crest=Math.max(crest,(.75+.25*hash(seed))*Math.pow(sat(1-flank),1.12));
                }
                return .09+.91*crest+.19*(variation(u*.71+layer*37)-.5)
                    +.075*(variation(u*1.9+layer*11)-.5);
            }
            function slope(u,layer,t){
                const range=ranges[layer],start=layer===0?0:ranges[layer-1].end;
                if(!layer && t===0){
                    const k=Math.floor(u),a=ground(k,-19),b=ground(k+1,-19);
                    return a.map((v,i)=>v+(b[i]-v)*(u-k));
                }
                const d=start+(range.end-start)*t;
                const bend=2.7*Math.sin(u*.14)+1.15*Math.sin(u*.29);
                const spread=1+.09*Math.sin(.23*u)+.055*Math.sin(.46*u);
                const drift=ease(d/14);
                const crest=.59+.14*(variation(u*.17+layer*47)-.5);
                const front=t/crest,back=(1-t)/(1-crest);
                const faceRatio=Math.min(front,back),relief=Math.pow(sat(faceRatio),.91);
                const bedStart=layer===0?ground(u,-19)[1]-y:ranges[layer-1].bed;
                const bed=bedStart+(range.bed-bedStart)*ease(t);
                const spur=(1-relief)*(2.8*Math.sin(u*.22+layer)+1.8*Math.sin(u*.61+layer));
                const gullies=.72*variation((u+spur)*1.44+layer*18)+.28*variation(u*3.2-layer);
                const erosion=relief*(1-relief)*range.height*.85*(gullies-.58);
                const height=bed+range.height*relief*summit(u+spur,layer)+erosion;
                // Частично выпрямляем изгиб русла с расстоянием. Гряды имеют свои отроги и седловины.
                const cross=-19*spread+bend-d+drift*(19*(spread-1)-bend)
                    +.68*Math.sin(u*.29+layer*2)*relief;
                return [x+.82*u+.57*cross,y+height,z-.57*u+.82*cross];
            }
            const du=gpu ? .5 : 1, steps=gpu ? 12 : 8;
            for(let layer=0;layer<ranges.length;layer++){
                const range=ranges[layer];
                function vertex(u,t){
                    const p=slope(u,layer,t),l=slope(u-.12,layer,t),r=slope(u+.12,layer,t);
                    const f=slope(u,layer,Math.max(0,t-.018)),b=slope(u,layer,Math.min(1,t+.018));
                    const a=r.map((v,i)=>v-l[i]),c=b.map((v,i)=>v-f[i]);
                    let nx=a[1]*c[2]-a[2]*c[1],ny=a[2]*c[0]-a[0]*c[2],nz=a[0]*c[1]-a[1]*c[0];
                    const len=(Math.hypot(nx,ny,nz)||1)*(ny<0?-1:1);
                    nx/=len;ny/=len;nz/=len;
                    const light=sat(.40+.60*(-.78*nx+.48*ny+.40*nz));
                    let color=blend(range.shade,range.sun,light);
                    if(layer>=2 && !gpu){
                        const height=p[1]-y, snow=ease((height-3.3+1.05*ny+.8*variation(u*1.4))/.95);
                        color=blend(color,blend(0xaebdca,0xf1e6d4,light),snow);
                    }
                    if(layer===0)color=blend(0x718a78,color,ease(t*3));
                    return {p,color,normal:[nx,ny,nz]};
                }
                function columnAt(u){
                    const column=[];
                    for(let j=0;j<=steps;j++)column.push(vertex(u,j/steps));
                    return column;
                }
                let left=columnAt(-extent);
                kind=7+layer;
                const columns=Math.round(2*extent/du);
                for(let i=1;i<=columns;i++){
                    const right=columnAt(-extent+i*du);
                    for(let j=0;j<steps;j++){
                        const quad=[left[j],right[j],right[j+1],left[j+1]];
                        const colors=quad.map(v=>v.color);
                        face(quad.map(v=>v.p),blend(blend(colors[0],colors[1],.5),blend(colors[2],colors[3],.5),.5));
                        if(gpu){
                            faces[faces.length-1].colors=colors;
                            faces[faces.length-1].normals=quad.map(v=>v.normal);
                        }
                    }
                    left=right;
                }
            }
            // Небольшие ели подчёркивают масштаб ближних склонов и повторяют изгиб хребта.
            kind=7;
            for(let i=-extent*4;i<extent*4;i++){
                const u=(i+.65*hash(i+470))/4;
                if(variation(u*.30)<.40 || hash(i+156)<.25)continue;
                const t=.16+.54*hash(i+82), p=slope(u,0,t);
                const h=.15+.54*hash(i+596), w=.23*h;
                const tint=blend(0x496d65,0x7a9180,t*.75);
                for(let j=0;j<2;j++){
                    const s=w*(1-j*.31),base=p[1]+j*h*.34;
                    face([[p[0]-.82*s,base,p[2]+.57*s],[p[0]+.82*s,base,p[2]-.57*s],
                        [p[0],base+h*(.65-.03*j),p[2]]],tint);
                }
            }
            kind=0;
            for(let i=firstSlope;i<faces.length;i++)faces[i].depth-=300;
        });
        function street(u,bank,offset=0) {
            const bend=.72*Math.sin(u*.60)+.48*Math.cos(u*.28);
            return ground(u,bank*(5.9+bend)+offset);
        }
        // Individual plots leave courtyards, forks and gaps along both banks.
        // [along river, bank, setback from lane, yaw, half-width, half-length, floors, use]
        const plots=[
            [-4.8,1,2.0,-.44,.63,.76,1],[-2.2,1,-1.45,.86,.64,.99,2],
            [2.5,1,2.55,-.78,.76,1.30,1,'stable'],[5.1,1,-1.63,.48,.60,.86,1],
            [8.0,1,2.1,.14,.78,.93,2],[9.8,1,-1.55,-.64,.61,.70,1],
            [15.05,1,3.35,.88,.65,1.25,1],[17.1,1,-1.4,-.26,.76,1.12,2],
            [19.1,1,2.4,-.95,.67,.86,1],[22.8,1,-1.55,.38,.68,1.33,1],
            [-5.4,-1,-1.65,.70,.74,.82,2],[-2.8,-1,1.3,-.38,.59,.87,1],
            [4.9,-1,-1.5,.25,.66,1.19,1],[9.4,-1,1.65,-.56,.69,.81,2],
            [14.3,-1,-2.3,.91,.74,.89,1],[17.7,-1,1.42,-.35,.77,1.04,1,'smith'],
            [21.3,-1,-1.96,.36,.65,1.22,2],[24.6,-1,1.44,-.63,.59,.84,1],
            [-20.5,1,2.1,-.32,.61,.84,1],[-17.6,1,-1.5,.78,.70,.97,2],
            [-14.2,1,1.8,-.91,.83,1.10,1],[-11.7,1,-1.4,.29,.56,.76,1],
            [-8.4,1,1.95,.55,.69,1.08,2],[-19.6,-1,-2.2,.66,.78,1.06,1],
            [-16.1,-1,1.6,-.48,.62,.78,1],[-13.4,-1,-2.2,.22,.69,.93,2],
            [-10,-1,1.6,-.82,.63,.88,1],[-7.7,-1,-1.5,.43,.57,.73,1],
            [25.8,1,2,-.72,.74,.95,2],[29.4,1,-1.6,.58,.61,.91,1],
            [32.8,1,2,.38,.86,1.19,1],[34.2,-1,-1.7,-.37,.61,.81,1],
            [28.1,-1,-2.3,.77,.73,1.10,2],[31.1,-1,1.8,-.63,.58,.79,1]
        ];
        const start=street(6,-1), end=street(13.6,1);
        const runX=end[0]-start[0], runZ=end[2]-start[2], span=Math.hypot(runX,runZ);
        // Обрезаем полигон покрытия по границам помоста. Под аркой остаётся река.
        function groundRoad(vertices, color) {
            let inside=vertices;
            const halfPlanes=[
                p=>((p[0]-start[0])*runX+(p[2]-start[2])*runZ)/span,
                p=>span-((p[0]-start[0])*runX+(p[2]-start[2])*runZ)/span,
                p=>.57+((p[0]-start[0])*runZ-(p[2]-start[2])*runX)/span,
                p=>.57-((p[0]-start[0])*runZ-(p[2]-start[2])*runX)/span
            ];
            for(const distance of halfPlanes){
                const keep=[],outside=[];
                for(let i=0;i<inside.length;i++){
                    const a=inside[i],b=inside[(i+1)%inside.length],da=distance(a),db=distance(b);
                    (da>=0?keep:outside).push(a);
                    if((da>=0)!==(db>=0)){
                        const cut=a.map((v,k)=>v+(b[k]-v)*da/(da-db));
                        keep.push(cut); outside.push(cut);
                    }
                }
                if(outside.length>=3){
                    face(outside.map(([x,y,z])=>[x,y+.045,z]),color);
                    faces[faces.length-1].kind=6;
                    faces[faces.length-1].depth-=53;
                }
                inside=keep;
                if(inside.length<3)break;
            }
        }
        cached('lanes',()=>{
            const halfWidth=u=>.035+.155*Math.min(1,(u-LANE_START)/1.4,(LANE_END-u)/1.4);
            for(const bank of [-1,1]) for(let u=LANE_START;u<LANE_END;u+=.25) {
                const a=halfWidth(u),b=halfWidth(u+.25);
                groundRoad([street(u,bank,-a),street(u+.25,bank,-b),
                    street(u+.25,bank,b),street(u,bank,a)],0xd6bb90);
            }
        });
        function bridgePoint(t,side,elevation) {
            return [start[0]+t*runX-side*runZ/span,elevation,start[2]+t*runZ+side*runX/span];
        }
        function deckHeight(t) {
            return start[1]*(1-t)+end[1]*t+1.64*Math.sin(Math.PI*t);
        }
        function vaultHeight(t) {
            const radius=(t-.5)/.40;
            return y-.32+1.84*Math.sqrt(Math.max(0,1-radius*radius));
        }
        cached('bridge',()=>{
        kind=3;
        for(let i=0;i<20;i++) {
            const a=i/20,b=(i+1)/20, lowA=vaultHeight(a),lowB=vaultHeight(b);
            const topA=deckHeight(a),topB=deckHeight(b);
            face([bridgePoint(a,-.55,topA),bridgePoint(b,-.55,topB),
                bridgePoint(b,.55,topB),bridgePoint(a,.55,topA)],0xc4b298);
            face([bridgePoint(a,-.55,lowA),bridgePoint(b,-.55,lowB),
                bridgePoint(b,.55,lowB),bridgePoint(a,.55,lowA)],0x696a68);
            for(const edge of [-.55,.55]) {
                const stone=[0xa69b8b,0xb5aa98,0x998f81][i%3];
                face([bridgePoint(a,edge,lowA),bridgePoint(b,edge,lowB),
                    bridgePoint(b,edge,topB+.20),bridgePoint(a,edge,topA+.20)],stone);
                const outside=edge*1.025;
                face([bridgePoint(a,outside,lowA),bridgePoint(b,outside,lowB),
                    bridgePoint(b,outside,lowB+.19),bridgePoint(a,outside,lowA+.19)],blend(stone,0xf3debc,.36));
                face([bridgePoint(a,edge,topA+.20),bridgePoint(b,edge,topB+.20),
                    bridgePoint(b,edge*.77,topB+.20),bridgePoint(a,edge*.77,topA+.20)],0xd0c2ab);
            }
        }
        kind=0;
        });
        for (const t of [.045,.955]) for (const side of [-.55,.55]) {
            const [lx,ly,lz]=bridgePoint(t,side,deckHeight(t));
            box(lx,ly,lz,.23,.44,.23,0xa69887);
            box(lx,ly+.42,lz,.30,.09,.30,0xd1c5ac);
            column(lx,ly+.50,lz,.044,.46,.044,0x535457,5);
            column(lx,ly+.96,lz,.13,.21,.15,blend(0xc1b39a,0xffb854,night),6,1,true);
            column(lx,ly+1.17,lz,.18,.12,.035,0x555e65,6);
        }
        cached('village',()=>{
        // Резервируем всю ширину русла, обе улицы, мост и уже проложенные подходы.
        const roadNodes=[], riverNodes=[], entrances=[], footprints=[];
        for(let u=LANE_START-1;u<=LANE_END+1;u+=.25){
            for(const bank of [-1,1])roadNodes.push(street(u,bank));
            riverNodes.push(ground(u,0));
        }
        function segmentDistance(px,pz,a,b){
            const vx=b[0]-a[0],vz=b[2]-a[2],n=vx*vx+vz*vz;
            const t=Math.max(0,Math.min(1,((px-a[0])*vx+(pz-a[2])*vz)/(n||1)));
            return Math.hypot(px-a[0]-t*vx,pz-a[2]-t*vz);
        }
        function locatePlot(u,bank,lane,radius){
            // Перебираем участки от ближайшего. В тесном месте переходим на другой край улицы.
            for(const shift of [0,-.65,.65,-1.5,1.5,-2.5,2.5]){
                const anchor=street(u+shift,bank),a=street(u+shift-.2,bank),b=street(u+shift+.2,bank);
                const dx=b[0]-a[0],dz=b[2]-a[2],len=Math.hypot(dx,dz);
                for(let extra=0;extra<=4;extra+=.45)for(const side of [Math.sign(lane),-Math.sign(lane)]){
                    const nx=-dz/len*side,nz=dx/len*side,offset=radius+.65+extra;
                    const hx=anchor[0]+nx*offset,hz=anchor[2]+nz*offset;
                    if(roadNodes.some(p=>Math.hypot(hx-p[0],hz-p[2])<radius+.32))continue;
                    if(riverNodes.some(p=>Math.hypot(hx-p[0],hz-p[2])<radius+2.3))continue;
                    if(segmentDistance(hx,hz,start,end)<radius+.85)continue;
                    if(entrances.some(([a,b])=>segmentDistance(hx,hz,a,b)<radius+.18))continue;
                    const centre=[hx,0,hz];
                    if(footprints.some(f=>Math.hypot(hx-f.x,hz-f.z)<radius+f.r+.20 ||
                        segmentDistance(f.x,f.z,anchor,centre)<f.r+.2))continue;
                    return {hx,hz,nx,nz,lanePoint:anchor};
                }
            }
        }
        for(const [i,[u,bank,lane,yaw,w,d,floors,use]] of plots.entries()) {
            const radius=Math.hypot(w+.2+(use==='stable'?2.55:use==='smith'?1:0),d+.18);
            const plot=locatePlot(u,bank,lane,radius);
            if(!plot)continue;
            const {hx,hz,nx,nz,lanePoint}=plot;
            footprints.push({x:hx,z:hz,r:radius});
            function elevation(px,pz){
                const dx=px-x,dz=pz-z,det=.82*.82+.57*.57;
                const u=(.82*dx-.57*dz)/det;
                const v=((.57*dx+.82*dz)/det-2.7*Math.sin(u*.14)-1.15*Math.sin(u*.29))/
                    (1+.09*Math.sin(.23*u)+.055*Math.sin(.46*u));
                return ground(u,v)[1];
            }
            const hy=elevation(hx,hz), angle=Math.atan2(-nx,-nz)+yaw*.23;
            const sin=Math.sin(angle),cos=Math.cos(angle);
            const door=[hx+sin*(d+.12),hy,hz+cos*(d+.12)];
            entrances.push([lanePoint,door]);
            const pathX=door[0]-lanePoint[0],pathZ=door[2]-lanePoint[2],dist=Math.hypot(pathX,pathZ)||1;
            function path(t,side){
                const px=lanePoint[0]+pathX*t-side*.13*pathZ/dist;
                const pz=lanePoint[2]+pathZ*t+side*.13*pathX/dist;
                return [px,elevation(px,pz),pz];
            }
            // Тупик заканчивается площадкой перед дверью; боковой вход не пересекает двор.
            for(let seg=0;seg<8;seg++)groundRoad([path(seg/8,-1),path(seg/8,1),
                path((seg+1)/8,1),path((seg+1)/8,-1)],0xcdba98);
            modelPose={x:hx,y:hy,z:hz,cos,sin};
            cottage(w,d,floors,i,use);

            if(use==='smith') smithy(w);
            if(use==='stable') paddock(w,d);
            modelPose=null;
        }
        for(const [u,bank,lane,yaw] of [[11.2,1,3,.72],[20.8,1,2.6,-.38],[-.8,-1,-2.25,.34],
            [-15.9,1,1.8,.12],[-11.8,-1,-2,.47],[30.8,1,1.7,.20]]) {
            const plot=locatePlot(u,bank,lane,1.05);
            if(!plot)continue;
            const gx=plot.hx,gz=plot.hz,gy=plot.lanePoint[1]+.05;
            footprints.push({x:gx,z:gz,r:1.05});
            modelPose={x:gx,y:gy,z:gz,cos:Math.cos(yaw),sin:Math.sin(yaw)};
            for(let row=0;row<4;row++) {
                const px=(row-1.5)*.32;
                box(px,0,0,.25,.09,1.72,0x73533a);
                for(let j=0;j<6;j++)
                    column(px,.09,(j-2.5)*.25,.105,.13+.07*noise[j+row],.055,row%2?0x789747:0xaab859,5);
            }
            modelPose=null;
        }
        villageClearance=(px,pz,r)=>footprints.every(f=>Math.hypot(px-f.x,pz-f.z)>f.r+r)
            && roadNodes.every(p=>Math.hypot(px-p[0],pz-p[2])>r+.26)
            && entrances.every(([a,b])=>segmentDistance(px,pz,a,b)>r+.18);
        });
        // A fishing landing on the near bank, upstream of the town bridge.
        const quay=ground(4.3,2.6);
        modelPose={x:quay[0],y:y+.34,z:quay[2],cos:.82,sin:.572};
        for(const px of [-.46,.46]) for(const pz of [-1.95,-.13])
            column(px,-.59,pz,.095,.83,.083,0x68533d,5);
        for(let j=0;j<9;j++) box(0,-.06,-j*.245,1.03,.11,.235,j%3?0x9c7d59:0xb49769);
        column(.28,.06,-.48,.22,.42,.20,0x846543,8);
        column(.28,.32,-.48,.22,.045,.22,0x565950,8);
        const bob=reduceMotion?0:.035*Math.sin(time*1.8);
        const hull=ring(-1.13,-.24+bob,-1.73,.40,8,2.42);
        solid(ring(-1.13,-.47+bob,-1.73,.19,8,3.5),hull,0x75523c);
        face(ring(-1.13,-.22+bob,-1.73,.31,8,2.62),0x453a31);
        for(const dz of [-.28,.24]) box(-1.13,-.19+bob,-1.73+dz,.63,.055,.13,0xb49165);
        rod([-.50,.18,-1.95],[-.94,-.20+bob,-2.19],.019,0xc5aa81);
        modelPose=null;
        // Reed clumps and worn stones punctuate the shallow water along each shore.
        for(let i=0;i<33;i++) {
            const u=-9+i*1.12,bank=i%2?1:-1;
            if(Math.abs(u)<1.9 || Math.abs(u-4.3)<1.7) continue;
            const [rx,ry,rz]=ground(u,bank*(1.70+.36*noise[i]));
            for(let j=0;j<4;j++) {
                const dx=(noise[i+j]-.5)*.46, dz=(noise[i+13+j]-.5)*.32;
                face([[rx+dx-.038,ry,rz+dz],[rx+dx+.035,ry,rz+dz],
                    [rx+dx+.08+dx*.45,ry+.22+noise[i+j]*.28,rz+dz-.04]],j%2?0x738457:0xa0a56a);
            }
            if(i%3===0) column(rx+.21,ry-.035,rz,.25,.15,.16,0x93948b,6,.73);
        }
        for(let i=0;i<18;i++) {
            const u=6.7+26*Math.sin(time*(.032+.010*noise[i])+i*2.4);
            const crossing=(1+Math.sin(time*.105+i*1.7))/2;
            const [px,py,pz]=i<2
                ? bridgePoint(crossing,(i-.5)*.35,deckHeight(crossing))
                : street(u,i%2?1:-1,(noise[i]-.5)*.30);
            const gait=reduceMotion?0:.055*Math.sin(time*5+i);
            for(const side of [-1,1]) box(px+side*.08,py+.02,pz+side*gait,.08,.20,.10,0x574e48);
            column(px,py+.18,pz,.15,.28,.10,[0x975e55,0x698096,0xb59c62][i%3],5);
            column(px,py+.46,pz,.09,.14,.08,0xe3ba94,6);
        }
        cached('woods',()=>{
        // A few stands of trees establish the scale of the land below the island.
        for (let i=0;i<30;i++) {
            const u=(i-15)*2.7;
            const v=(i%2?1:-1)*(4.6+noise[i]*5);
            const [tx,ty,tz]=ground(u,v);
            if(!villageClearance(tx,tz,1)) continue;
            pine(tx,ty,tz,.48+noise[i+20]*.47);
        }
        if(gpu){
            // Сады и полосы пашни на свободных склонах, в стороне от застройки.
            for(const [u,v] of [[-12,12],[-16,14],[-18,11],[-23,8],[30,11],[34,13],[28,-12],[22,18],[-8,18],[4,19]]){
                const [tx,ty,tz]=ground(u,v);
                if(!villageClearance(tx,tz,1.3))continue;
                orchardTree(tx,ty,tz,.69+noise[Math.abs(u)]*.49,u%3===0);
            }
            for(const [u,v] of [[-18,15],[-29,-10],[28,15],[23,17],[-6,17]]){
                for(let row=0;row<13;row++)for(let band=0;band<6;band++){
                    const along=u+band*.73,across=v+row*.21;
                    const lift=([x,y,z])=>[x,y+.045,z];
                    const verts=[ground(along,across),ground(along+.73,across),
                        ground(along+.73,across+.19),ground(along,across+.19)].map(lift);
                    face(verts,[0xb3a376,0x9c9b68,0xb6ae7a][row%3]);
                }
            }
        }
        for(let i=0;i<114;i++){
            const patch=Math.floor(i/9), angle=i*2.4;
            const u=patch*6.1-41+3.2*Math.sin(angle)*noise[i%64];
            const v=-16+4*Math.sin(patch*2.77)+4*Math.cos(angle)*noise[(i+9)%64];
            const [tx,ty,tz]=ground(u,v);
            if(!villageClearance(tx,tz,1))continue;
            pine(tx,ty,tz,.42+noise[(i*17)%64]*.63);
        }
        });
        for(let i=first;i<faces.length;i++) faces[i].depth-=500;
    }
    function waterfall(left,right) {
        const x=(left[0]+right[0])/2, z=(left[2]+right[2])/2, lipY=left[1];
        const dx=(right[0]-left[0])/2, dz=(right[2]-left[2])/2;
        const halfWidth=Math.hypot(dx,dz);
        const nx=-dz/halfWidth, nz=dx/halfWidth;
        const throwDistance=1.16*(1-Math.exp(-4));
        const impact=[x+nx*throwDistance,lipY-WATERFALL_DROP,z+nz*throwDistance];
        valleyFloor=impact[1];
        valley(impact);
        const segments=128, step=tau/segments;
        const mouth=Math.round((Math.atan2(z/8.1,x/9.8)+.07)/step);
        const halfMouth=3;
        function mixWaterColor(from,to,t) {
            const channel=shift=>Math.round(((from>>shift)&255)*(1-t)+((to>>shift)&255)*t);
            return (channel(16)<<16)|(channel(8)<<8)|channel(0);
        }
        function wave(a,d) {
            return Math.sin(24*a-2.1*time+d*2)+.48*Math.sin(39*a+3*d-3*time);
        }
        function bank(a,d) {
            const bend=.53*Math.sin(3*a+.4)+.34*Math.sin(5*a)+.17*Math.sin(7*a-.7);
            const wet=Math.max(0,1-Math.abs(d));
            return [(9.8+bend+d)*Math.cos(a),-.07+wet*.065*wave(a,d),(8.1+bend+d)*Math.sin(a)];
        }
        const layers=[-.95,-.73,-.42,-.12,.22,.53,.80,.96];
        const palette=[0xa49c76,0x84bcaf,0x66a9a6,0x438c99,0x549ba4,0x79b4ae,0xabac85];
        kind=5;
        const waterStart=faces.length;
        for(let i=0;i<segments;i++) {
            const a=i*step,b=(i+1)*step;
            for(let j=1;j<layers.length;j++) {
                const d=layers[j-1],e=layers[j];
                const light=1+.055*wave(a,(d+e)*.5);
                // The outer bank opens into the outflow. Fade from the deep channel
                // to shallows only along the two shores of the fork.
                const side=Math.abs((i+.5-mouth)/halfMouth);
                const opening=Math.max(0,Math.min(1,(1-side)*3))*Math.max(0,Math.min(1,(e+.12)/.65));
                face([bank(a,d),bank(b,d),bank(b,e),bank(a,e)],
                    mixWaterColor(palette[j-1],0x539ca5,opening),light);
            }
            // A crescent of dry sand widens into a beach on the sunlit bank.
            const sandWidth=Math.pow(Math.max(0,Math.cos(a-.72)),12)*.85;
            const nextWidth=Math.pow(Math.max(0,Math.cos(b-.72)),12)*.85;
            if(sandWidth+nextWidth>.015)
                face([bank(a,.96),bank(b,.96),bank(b,.96+nextWidth),bank(a,.96+sandWidth)],0xe1c999);
        }
        for(let i=0;i<22;i++) {
            const a=.45+noise[i]*.54;
            const [px,py,pz]=bank(a,1.04+noise[i+23]*.34);
            face(ring(px,py+.035,pz,.034+noise[i+11]*.061,5,.63),i%3===0?0xb3a184:0xf1d8aa);
        }
        for(let i=0;i<70;i++) {
            const a=i*tau/70+time*.11,d=.57*Math.sin(i*2.1);
            face([bank(a,d),bank(a+.024,d+.08),bank(a+.055,d+.09),bank(a+.025,d+.045)],0xb6dbcf);
        }
        // Reuse the river's outer mesh edge, including its intermediate vertices.
        // Side -1 is the upstream (negative-x) shore at this bend.
        const mouthEdge=Array.from({length:2*halfMouth+1},(_,i)=>bank((mouth+halfMouth-i)*step,.96));
        function chute(t,side) {
            const u=(side+1)*halfMouth;
            const i=Math.max(0,Math.min(mouthEdge.length-2,Math.floor(u)));
            const f=u-i;
            const start=mouthEdge[i].map((v,k)=>v+(mouthEdge[i+1][k]-v)*f);
            const endX=x+dx*side, endZ=z+dz*side;
            // Cubic controls pull the head of the stream outward and bring the
            // last section into alignment with the falling sheet.
            const q=1-t, axis=mouth*step;
            const p1x=start[0]+(endX-start[0])*.30+Math.cos(axis)*.18;
            const p1z=start[2]+(endZ-start[2])*.30+Math.sin(axis)*.18;
            const p2x=endX-nx*.52, p2z=endZ-nz*.52;
            return [q*q*q*start[0]+3*q*q*t*p1x+3*q*t*t*p2x+t*t*t*endX,
                start[1]+(lipY-start[1])*t*t+.035*t*q*wave(t,side),
                q*q*q*start[2]+3*q*q*t*p1z+3*q*t*t*p2z+t*t*t*endZ];
        }
        for(let i=0;i<24;i++) {
            const a=i/24,b=(i+1)/24;
            for(let j=0;j<2*halfMouth;j++) {
                const d=j/halfMouth-1,e=(j+1)/halfMouth-1;
                const side=Math.abs((d+e)*.5);
                const opening=Math.min(1,(1-side)*3);
                const startColor=mixWaterColor(palette[palette.length-1],0x539ca5,opening);
                const endColor=side>.8?0x91c7bb:0x78bec4;
                face([chute(a,d),chute(b,d),chute(b,e),chute(a,e)],
                    mixWaterColor(startColor,endColor,b),1+.032*wave(mouth*step+a,d));
            }
        }
        for(let i=0;i<19;i++) {
            const t=(noise[i]+time*.37)%1,d=(noise[i+18]-.5)*1.48;
            const mid=Math.min(1,t+.036),end=Math.min(1,t+.088);
            face([chute(t,d),chute(mid,d+.029),chute(end,d+.014),chute(mid,d-.013)],0xb5dad3);
        }
        for(let i=waterStart;i<faces.length;i++) faces[i].depth=-40+(i-waterStart)*.0001;
        // Curved sections follow the water over the lip and narrow as it accelerates.
        function surface(t, angle) {
            const reach = 1-Math.exp(-4*t);
            const ripple = .045*Math.sin(angle*3 + 19*t - time*4);
            const lateral=(1-.46*t+ripple*reach)*Math.cos(angle);
            const outward=1.16*reach+(.32+ripple)*reach*Math.sin(angle);
            return [x+dx*lateral+nx*outward,lipY-WATERFALL_DROP*t*t,z+dz*lateral+nz*outward];
        }
        const sides = 12, levels = 12;
        let upper = Array.from({length:sides},(_,i)=>surface(0,tau*i/sides));

        for (let row=1; row<=levels; row++) {
            const t = row/levels;
            const lower = Array.from({length:sides},(_,i)=>surface(t,tau*i/sides));
            for (let i=0; i<sides; i++) {
                const j=(i+1)%sides;
                const normal=Math.sin(tau*(i+.5)/sides);
                const glint=.055*Math.sin(row*.88-time*4+i*1.56);
                face([upper[i],upper[j],lower[j],lower[i]],blend(0x569db3,0xa4dedb,(normal+1)*.5),.84+.17*normal+glint);
            }
            upper=lower;
        }
        for (let i=0; i<24; i++) {
            const t=(time*.48+noise[i])%1;
            const angle=.35+noise[i+17]*2.22;
            const point=(u,a)=>{
                const [px,py,pz]=surface(u,a);
                return [px,py+.019,pz+.055];
            };
            face([point(t,angle),point(t,angle+.09),point(Math.min(1,t+.062),angle+.045)],
                i%3===0?0xd5f8f8:0xb3e9ef);
        }
        // Short ballistic arcs originate exactly where the channel rolls over the rock.
        for (let i=0; i<30; i++) {
            const t=(time*(.9+.5*noise[i])+noise[i+24])%1;
            const spread=noise[i+12]-.5;
            const across=spread*(1.9+1.5*t), forward=.09+t*(.65+noise[i+22]);
            const px=x+dx*across+nx*forward;
            const py=lipY+.14+(2.6+noise[i]*1.8)*t-5.1*t*t;
            const pz=z+dz*across+nz*forward;
            const r=(.038+.043*noise[i+11])*(1-.45*t);
            face([[px-r,py,pz],[px,py+1.6*r,pz],[px+r,py,pz],[px,py-r,pz]],0xe3f9f7);
        }
        // Ring segments share the landing point with the falling sheet and the riverbed.
        for(let i=0;i<3;i++) {
            const phase=(time*.62+i/3)%1;
            const outer=ring(impact[0],impact[1]+.055,impact[2],.46+phase*.99,28,.75);
            const inner=ring(impact[0],impact[1]+.055,impact[2],.42+phase*1.01,28,.75);
            for(let j=0;j<outer.length;j++) {
                if ((j+i*3)%9===0) continue;
                const k=(j+1)%outer.length;
                face([outer[j],outer[k],inner[k],inner[j]],phase<.54?0xd4e9df:0x90beb9);
                faces[faces.length-1].depth=-180;
            }
        }
        kind=0;
        return project(impact);
    }
    function world() {
        // Two irregular cliff bands share their rim, keeping the island watertight.
        const rim=ring(0,-.15,0,14,18,.77).map(([x,y,z],i)=>[x*(.92+noise[i]*.13),y,z*(.92+noise[i]*.13)]);
        // Cut a level sill into the actual cliff edge. The chute and falling sheet share it.
        const rimPoint=(t,drop)=>rim[6].map((v,k)=>v+(rim[5][k]-v)*t-(k===1?drop:0));
        const lipLeft=rimPoint(.18,.29), lipRight=rimPoint(.55,.29);
        rim.splice(6,0,rimPoint(.59,0),lipRight,lipLeft,rimPoint(.14,0));
        const ledge=rim.map(([x,y,z],i)=>[x*.94,-1.4-noise[i+18]*1.6,z*.94]);
        const foot=rim.map(([x,y,z],i)=>[x*.62,-3.7-noise[i+30]*1.7,z*.62]);
        cached('island',()=>{
        kind=2;
        const mid=ledge.map(([x,y,z],i)=>[x*1.018,y+.33+noise[i]*.12,z*1.018]);
        const moss=rim.map(([x,y,z],i)=>[x*.996,y-.20-noise[i]*.18,z*.996]);
        solid(foot,ledge,0x656478,false,false);
        solid(ledge,mid,0x9c9186,false,false);
        solid(mid,moss,0x887c80,false,false);
        solid(moss,rim,0x6f886e,false,false);
        // Мох и свисающие плети крепятся к ободу скалы, каждая на своей высоте.
        for(let j=0;j<rim.length;j++){
            const a=rim[j],b=rim[(j+1)%rim.length];
            for(let k=0;k<3;k++){
                const t=.18+k*.29;
                const x=a[0]*(1-t)+b[0]*t,z=a[2]*(1-t)+b[2]*t;
                if(Math.hypot(x-lipLeft[0],z-lipLeft[2])<1.8)continue;
                const len=.45+1.85*noise[(j*3+k)%64];
                let prev=[x*1.006,-.13,z*1.006];
                for(let h=1;h<=6;h++){
                    const u=h/6, px=x*(1.009-.015*u)+.08*Math.sin(h+j), pz=z*(1.009-.015*u);
                    const tip=[px,-.13-u*len,pz];rod(prev,tip,.024,0x436c55);
                    const side=h%2?1:-1;
                    face([tip,[px+side*.17,tip[1]+.05,pz+.04],[px+side*.20,tip[1]-.17,pz+.05]],h<3?0x75a06c:0x578267);
                    prev=tip;
                }
            }
        }
        kind=1;
        for(let i=0;i<rim.length;i++)face([[0,-.21,0],rim[i],rim[(i+1)%rim.length]],0x668274,1.13);
        kind=0;
        });
        // Ground and cliff faces form the background for everything on the island.
        for (const polygon of faces) polygon.depth -= 100;
        const mist = waterfall(lipLeft,lipRight);
        cached('grove',()=>{
        if(!gpu) for (const [x,z,r] of [[0,0,4.5],[-5,-4,2],[5,-4,2],[-5,4,2],[5,4,2],[-9,-2,1.8],[7,-6,1.7]]) {
            face(ring(x+.65,-.12,z+.32,r,10,.65),0x566e60);
            faces[faces.length-1].depth -= 50;
        }
        for (const [x,z,r] of [[-9,-2,1.5],[-8,-4,1.7],[-10,1,1.1],[5,-7,1.45],[7,-6,1.1],[10,-3,1.35],[-7,5,1.1]]) pine(x,-.15,z,r);
        for(let i=0;i<13;i++) {
            const a=i*tau/13;
            column(11*Math.cos(a),-.14,8.4*Math.sin(a),.28+noise[i]*.55,.25+noise[i]*.55,.19,0x9b9596,5);
        }
        for(let i=0;i<42;i++) {
            const a=i*2.4, radius=6.8+noise[i]*4.7;
            const x=radius*Math.cos(a), z=radius*.76*Math.sin(a);
            if(Math.abs(x)<1.7 && z>3) continue;
            face([[x,0,z],[x+.13,.29,z],[x+.18,0,z+.06]],0x9baa79);
            face([[x+.1,0,z],[x+.33,.18,z+.08],[x+.24,0,z+.12]],0xaabc83);
        }
        for(let j=0;j<145;j++){
            const a=j*2.399963, r=6+noise[j%64]*5.3;
            const x=Math.cos(a)*r,z=Math.sin(a)*r*.77;
            if((Math.abs(x)<1.6&&z>3)||Math.abs(Math.hypot(x/9.8,z/8.1)-1)<.16)continue;
            const f=.11+noise[(j*11)%64]*.10;
            face([[x,-.13,z],[x+.05,.14,z],[x+.12,-.13,z]],0x85a276);
            if(j%3===0){
                face(ring(x,.14,z,f,7,.75),j%2?0xe5c196:0xc6a7c0);
                face(ring(x,.16,z,f*.38,5),0xf4d8a0);
            }
        }
        // Мозаика вокруг алтаря: каменное кольцо, радиальные дорожки и латунные вставки.
        const tileCount=36;
        for(let j=0;j<tileCount;j++){
            const a=j*tau/tileCount,b=(j+.95)*tau/tileCount;
            for(let k=0;k<2;k++){
                const r=2.79+.49*k, edge=r+.46;
                face([[r*Math.cos(a),-.035,r*Math.sin(a)],[edge*Math.cos(a),-.035,edge*Math.sin(a)],
                      [edge*Math.cos(b),-.035,edge*Math.sin(b)],[r*Math.cos(b),-.035,r*Math.sin(b)]],
                      [0x9dada5,0xb1bbae,0x8eaaa0][(j+k)%3]);
            }
        }
        for(let i=0;i<14;i++) {
            const a=i*tau/14;
            face(ring(3*Math.cos(a),.035,3*Math.sin(a),.1,4),0xf6c97b,1,true);
        }
        });
        kind=3;
        const damage=Number(sceneElement.dataset.damage)||0;
        for(let i=-4;i<=4;i++) {
            for(const [x,z,side] of [[i,-4,false],[i,4,false],[-5,i,true],[5,i,true]]) {
                if(z===4 && Math.abs(x)<2) continue;
                const h=(side?2.2:2.4)-(z===4 && damage && i===3 ? damage*.52:0);
                box(x,0,z,side?.62:.99,h,side?.99:.62, i%2?0x9b969f:0xa6a0a6);
                if(i%2===0) box(x,h,z,.58,.43,.58,0xc2b9b7);
            }
        }
        // Inner wall walks sit behind the merlons and stop before the tower roofs.
        for (const side of [-1,1]) box(side*4.47,1.96,0,.92,.24,6.0,0x98959d);
        box(0,2.16,-3.48,7.8,.24,.92,0x99969f);
        for(const x of [-5,5]) for(const z of [-4,4]) tower(x,z);
        kind=0;
        for(let i=0;i<10;i++) box(0,.04,4+i*.60,2.4,.16,.57,0xbaa58b);
        for (const side of [-1,1]) {
            box(side*1.08,.68,8.3,.10,.11,2.6,0x856748);
            for(const z of [7.08,8.3,9.52]) box(side*1.08,.10,z,.15,.69,.15,0x785d44);
        }
        for(let i=0;i<3;i++) column(0,i*.47,0,2.7-i*.43,.48,2.65-i*.43, i===2?0xc4a878:0x677483,8);
        const lift=2.6+.15*Math.sin(time*1.65);
        const middle=ring(0,lift+1,0,1.05,6,1,time*.24);
        const tip=[0,lift+3,0], bottom=[0,lift-.87,0];
        for(let i=0;i<6;i++) {
            const j=(i+1)%6;
            const color=sceneElement.classList.contains('is-defeat')?0x666177:[0x79f3dc,0xa3fff1,0x67c8ec,0x8093eb,0x508fbd,0x72e2e8][i];
            face([middle[i],middle[j],tip],color,1,true);
            face([middle[i],middle[j],bottom],color,.72,true);
        }
        const guardCount = Math.max(0,Math.min(10,Math.ceil(gameData.guardStrength/10)));
        const posts=Array.from({length:guardCount},(_,i)=>patrolPosition(i));
        const attackers = wavePositions(posts.filter(post=>!post.archer));
        for (let i=0; i<guardCount; i++) guard(i, attackers, posts[i]);
        for(let i=0;i<Math.min(4,gameData.upgrades.turrets);i++){
            const x=i%2?3.3:-3.3,z=i<2?2.8:-2.8;
            column(x,0,z,.48,1.55,.30,0x535f78,8);
            column(x,1.55,z,.46,.16,.45,0xc5a76d,8);
            column(x,1.71,z,.24,.63,.03,0x80f5e1,6,1,true);
        }
        const event=sceneElement.dataset.event;
        if(event?.startsWith('meteor')) {
            column(8,0,2,1.6,.18,1.4,0x554255);
            for(let i=0;i<3;i++) column(7.5+i*.5,.18,2+noise[i]*.5,.35,1+noise[i],.04,event==='meteor'?0xdc93fa:0x85b8be,5,1,true);
        }
        if(event==='caravan') wagon(3,7,.5);
        const elapsed=performance.now()-Number(sceneElement.dataset.supplyStarted);
        if(elapsed>=0 && elapsed<1700) {
            const p=elapsed/1700;
            const smooth=t=>t*t*(3-2*t);
            const travel=p<.48?smooth(p/.48):1-smooth(Math.min(1,(p-.48)/.52));
            actorAlpha=reduceMotion?1:smooth(Math.min(1,p/.17,(1-p)/.17));
            wagon(0,reduceMotion?5.5:9.65-4.15*travel,travel*5);
            actorAlpha=1;
        }
        if(event==='vision') enemyModel(plannedWave.type,0,6.25,0,.8,true);
        for (const enemy of attackers) {
            modelPose={x:enemy.x,y:enemy.y,z:enemy.z,sin:Math.sin(enemy.yaw),cos:Math.cos(enemy.yaw)};
            enemyModel(enemy.type,0,0,0,1,false,enemy.age/1000);
            modelPose=null;
            if (event==='caravan' && enemy.age>1300) {
                const t=(enemy.age/570)%1;
                const px=5+(enemy.x-5)*t, py=4+(enemy.y-3)*t, pz=4+(enemy.z-4)*t;
                face([[px,py,pz],[px+.05,py+.06,pz-.4],[px-.05,py+.08,pz-.4]],0xffb96b);
            }
        }
        return mist;
    }
    function wagon(x,z,roll) {
        box(x,.61,z,1.24,.53,1.91,0x996743);
        box(x,.99,z-.22,.86,.58,.86,0xb49563);
        column(x,1.07,z+.49,.44,.45,.30,0xd3b986,7);
        for(const side of [-1,1]) for(const axle of [-.62,.62]) {
            const wx=x+side*.70, wz=z+axle;
            const wheel=Array.from({length:12},(_,i)=>[wx,.52+.36*Math.cos(i*tau/12),wz+.36*Math.sin(i*tau/12)]);
            face(wheel,0x594336);
            for(let i=0;i<3;i++) {
                const a=roll+i*Math.PI/3, dy=.29*Math.cos(a), dz=.29*Math.sin(a);
                const edge=wx+side*.025;
                rod([edge,.52-dy,wz-dz],[edge,.52+dy,wz+dz],.025,0xc29b68);
            }
        }
    }
    function wavePositions(defenders) {
        const result = [];
        const now = performance.now();
        for (const [i, el] of [...enemiesLayer.querySelectorAll('[data-enemy]')].entries()) {
            const age = reduceMotion ? 1500 : now-Number(el.dataset.start);
            if (age < 0) continue;
            const side = i%2 ? 1 : -1;
            const type = el.dataset.enemy;
            const t = Math.min(1,age*(getEnemyStats(type).speed||1)/1300);
            const clash = Math.max(0,Math.sin((age-1300)/900*tau));
            const x = side*(12*(1-t)+(1.45+Math.floor(i/2)*1.2)*t);
            const z = 4.6+2.9*t+(t===1?.28*clash:0);
            const y = type==='flyer'?1.9+.23*Math.sin(age/230):type==='wisp'?1.05+.32*Math.sin(age/290+i):.04;
            const approach=Math.atan2(side*(1.45+Math.floor(i/2)*1.2-12),2.9);
            let closest={x:0,z:4}, minDistance=Infinity;
            for(const post of defenders) {
                const distance=Math.hypot(post.x-x,post.z-z);
                if(distance<minDistance){minDistance=distance;closest=post;}
            }
            const turn=Math.atan2(closest.x-x,closest.z-z)-approach;
            const yaw=approach+Math.atan2(Math.sin(turn),Math.cos(turn))*Math.max(0,(t-.72)/.28);
            result.push({x,y,z,type,age,yaw});
        }
        return result;
    }
    // Latitude bands give creatures rounded silhouettes and curved eye sockets.
    function oval(x,y,z,rx,ry,rz,color) {
        const sides=10, bands=6;
        let lower=ring(x,y-ry,z,0,sides);
        for (let row=1;row<=bands;row++) {
            const latitude=Math.PI*row/bands-Math.PI/2;
            const upper=ring(x,y+ry*Math.sin(latitude),z,rx*Math.cos(latitude),sides,rz/rx);
            for (let i=0;i<sides;i++) {
                const angle=tau*(i+.5)/sides;
                const worldAngle=angle-(modelPose ? Math.atan2(modelPose.sin,modelPose.cos) : 0);
                if ((.57*Math.cos(worldAngle)+.82*Math.sin(worldAngle))*Math.cos(latitude)+.46*Math.sin(latitude)<-.36) continue;
                const j=(i+1)%sides;
                face([lower[i],lower[j],upper[j],upper[i]],color,.88+.17*Math.sin(latitude)-.10*Math.cos(angle)*Math.cos(latitude));
            }
            lower=upper;
        }
    }
    function enemyModel(type,x,y,z,size,vision,age=0) {
        if(type==='wisp'){
            const t=vision?0:age, height=y+size*(.67+.09*Math.sin(t*2.3));
            for(let j=0;j<3;j++){
                const a=t*1.7+j*tau/3;
                const point=k=>[x+Math.cos(a+k*.7)*size*(.55-.07*k),height+(k*.25-.58)*size,z+Math.sin(a+k*.7)*size*.46];
                for(let k=0;k<4;k++)rod(point(k),point(k+1),.053*size,k%2?0x85e9fa:0x6692c9);
            }
            const waist=ring(x,height,z,.37*size,8);
            for(let i=0;i<8;i++){
                const j=(i+1)%8;
                face([waist[i],waist[j],[x,height+.61*size,z]],0xb1fff4,.8+i*.025,true);
                face([waist[i],waist[j],[x,height-.4*size,z]],0x58d8ee,1,true);
            }
            return;
        }
        if(type==='burrower'){
            oval(x,y+.55*size,z,size*.67,size*.45,size*.98,0x98684a);
            for(let k=-1;k<=1;k++) {
                oval(x,y+.68*size,z+k*.39*size,.64*size,.34*size,.28*size,0xb58e65);
                for(const side of [-1,1]){
                    const stride=Math.sin(age*9+k*2+side)*.17;
                    const foot=[x+side*.96*size,y+.05*size,z+(k*.43+stride)*size];
                    rod([x+side*.42*size,y+.49*size,z+k*.43*size],foot,.08*size,0x594952);
                }
            }
            for(const side of [-1,1]){
                const xx=x+side*.25*size;
                face([[xx-.15*size,y+.44*size,z+.83*size],[xx+.15*size,y+.44*size,z+.83*size],[xx+side*.17*size,y+.66*size,z+1.35*size]],0xf0d8a4);
            }
            return;
        }
        if(type==='colossus'){
            const h=size, step=Math.sin(age*5)*h*.13;
            for(const side of [-1,1]){
                box(x+side*.37*h,y,z+side*step,.48*h,.78*h,.61*h,0x5e5862);
                column(x+side*.90*h,y+.76*h,z-side*step,.35*h,.90*h,.46*h,0x796c6a,6);
                column(x+side*.77*h,y+1.53*h,z,.52*h,.47*h,.31*h,0xa38975,5);
            }
            column(x,y+.65*h,z,.72*h,1.25*h,.92*h,0x796d70,6);
            column(x,y+1.82*h,z,.43*h,.49*h,.36*h,0x9b8277,6);
            face([[x-.28*h,y+2.12*h,z+.37*h],[x+.28*h,y+2.12*h,z+.37*h],[x,y+1.98*h,z+.43*h]],0xffc07b,1,true);
            rod([x-.36*h,y+1.48*h,z+.66*h],[x+.16*h,y+.99*h,z+.69*h],.07*h,0xffab66);
            return;
        }
        const r=size*(type==='boss'?1.46:type==='armored'?.89:.73);
        const step=vision?0:Math.sin(age*9);
        for (const side of [-1,1]) {
            const legX=x+side*r*.43, legZ=z+side*step*.19*r;
            column(legX,y+.11*r,legZ,.19*r,.59*r,.16*r,0x544850,5);
            box(legX,y+.065*r*Math.max(0,side*step),legZ+.09*r,.35*r,.20*r,.48*r,0x4a4145);
        }
        const center=y+(1.37+.065*Math.abs(step))*r;
        if (type==='goblin') {
            column(x,y+.47*r,z,.51*r,.72*r,.38*r,0x83634b,7);
            oval(x,center+.24*r,z,.57*r,.54*r,.44*r,0x92ae61);
            for (const side of [-1,1]) {
                face([[x+side*.40*r,center+.49*r,z],[x+side*.99*r,center+.73*r,z-.07*r],[x+side*.51*r,center+.16*r,z+.08*r]],0x91a967);
                oval(x+side*.22*r,center+.32*r,z+.39*r,.095*r,.077*r,.052*r,0xffce75);
                column(x+side*.48*r,y+.69*r,z+.11*r,.14*r,.43*r,.18*r,0x849d57,5);
            }
            column(x+.57*r,y+.71*r,z+step*.13*r,.09*r,.76*r,.16*r,0x71503d,5);
            face([[x-.14*r,center+.22*r,z+.4*r],[x+.12*r,center+.2*r,z+.4*r],[x,center+.09*r,z+.69*r]],0x74894e);
            return;
        }
        const skin=vision?0xb592da:type==='armored'?0x707a8c:type==='boss'?0x975879:0x80668a;
        oval(x,center,z,r,.91*r,.86*r,skin);
        if(type==='armored'){
            column(x,center-.45*r,z,1.06*r,.46*r,.93*r,0x8495a2,10,.93);
            column(x,center+.46*r,z,.91*r,.29*r,.60*r,0xa2adb0,10,.93);
        }
        if(type==='runner'){
            for(const side of [-1,1]){
                face([[x+side*.32*r,center+.6*r,z],[x+side*.55*r,center+1.42*r,z-.42*r],
                    [x+side*.74*r,center+.53*r,z-.04*r]],0xe2a273);
                rod([x+side*.79*r,center-.1*r,z],[x+side*1.05*r,center-.62*r,z+.42*r],.085*r,0x965c52);
            }
        }
        if(type==='boss'){
            column(x,center+.55*r,z,.87*r,.16*r,.89*r,0xba9262,10);
            for(let i=0;i<6;i++){
                const a=tau*i/6;
                column(x+.72*r*Math.cos(a),center+.65*r,z+.72*r*Math.sin(a),.16*r,.56*r,.015*r,0xefbb76,5);
            }
        }
        // The eye faces forward in the creature’s local coordinates.
        const ex=x, ey=center+.17*r, ez=z+.78*r;
        oval(ex,ey,ez,.48*r,.47*r,.27*r,0xe9ddb7);
        oval(ex+.09*r,ey,ez+.21*r,.25*r,.28*r,.12*r,0xe59951);
        oval(ex+.12*r,ey,ez+.31*r,.105*r,.20*r,.055*r,0x2b2131);
        oval(ex+.15*r,ey+.10*r,ez+.35*r,.048*r,.055*r,.035*r,0xfff7db);
        if(type==='flyer') for(const side of [-1,1]) {
            const flap=Math.sin(age*6.4), flex=Math.sin(age*6.4-.55);
            const joint=(span,lift,sweep)=>[x+side*r*span,center+r*lift,z+r*sweep];
            const root=joint(.57,.18,-.12);
            const wrist=joint(1.40,.88+.53*flap,.19);
            const fingers=[joint(2.77,.53+.98*flex,-.47),joint(2.23,-.16+.78*flex,-1.10),
                joint(1.52,-.39+.53*flex,-1.28),joint(.72,-.35+.15*flex,-.87)];
            face([root,wrist,fingers[3]],0x874c68);
            for(let j=0;j<3;j++) {
                const a=fingers[j],b=fingers[j+1];
                const scallop=[(a[0]+b[0])/2,(a[1]+b[1])/2+r*.14,(a[2]+b[2])/2+r*.21];
                face([wrist,a,scallop],0xa75c76,.89+j*.035);
                face([wrist,scallop,b],0x82425c,1+j*.03);
            }
            rod(root,wrist,.075*r,0x543b50);
            for(const tip of fingers) rod(wrist,tip,.033*r,0x634558);
            face([wrist,joint(1.37,1.13+.53*flap,.29),joint(1.48,.90+.53*flap,.23)],0xe2c3a1);
        }
    }
    function drawClouds() {
        // Soft, shaded overlapping ellipsoids give each moving cloud volume.
        const unit=Math.min(width,height*1.65);
        const clouds=[[.14,.20,.16],[.53,.15,.11],[.88,.28,.16],[.06,.51,.13],[.91,.55,.12]];
        const lobes=[[-.49,.08,.48,.30],[-.24,-.05,.54,.42],[.08,-.12,.57,.47],[.39,.02,.49,.36],[.62,.10,.35,.25]];
        for(const [i,[start,y,size]] of clouds.entries()) {
            const travel=reduceMotion?0:time*(.004+i*.0007);
            const x=(((start+travel+.25)%1.5)+1.5)%1.5-.25;
            const r=unit*size;
            for(const [dx,dy,rx,ry] of lobes) {
                const cx=x*width+dx*r, cy=y*height+dy*r;
                const gradient=ctx.createRadialGradient(cx-rx*r*.3,cy-ry*r*.45,0,cx,cy,rx*r);
                gradient.addColorStop(0,hex(blend(0xfff9ef,0xc5cbe2,night))+'ed');
                gradient.addColorStop(.58,hex(blend(0xece8e2,0x929bb9,night))+'df');
                gradient.addColorStop(1,hex(blend(0xc6cbd1,0x626c8a,night))+'00');
                ctx.save();
                ctx.translate(cx,cy);
                ctx.scale(1,ry/rx);
                ctx.translate(-cx,-cy);
                ctx.fillStyle=gradient;
                ctx.beginPath(); ctx.arc(cx,cy,rx*r,0,tau); ctx.fill();
                ctx.restore();
            }
        }
    }
    function atmosphere(weather, cx, cy) {
        ctx.save();
        // Восходящие искры читаются на фоне неба, а не перекрывают передние башни.
        for(let i=0;i<18;i++){
            const t=(time*.21+i/18)%1;
            const a=t*2.8+i*2.4;
            ctx.globalAlpha=Math.sin(t*Math.PI)*(.32+night*.45);
            ctx.fillStyle=i%4===0?'#f7d29a':'#b8fff4';
            ctx.beginPath();ctx.arc(cx+scale*Math.cos(a)*(.62+t*.6),cy-scale*(.3+3*t),Math.max(.65,scale*.045),0,tau);ctx.fill();
        }
        ctx.globalAlpha=1;
        if(weather.effect==='rain'||weather.effect==='storm'){
            ctx.strokeStyle=night?'#b4c5ec55':'#cadde77a';
            for(let layer=0;layer<2;layer++){
                ctx.lineWidth=.7+layer*.6;
                ctx.beginPath();
                for(let i=0;i<(layer?45:100);i++){
                    const speed=.45+noise[i%64]*.3+layer*.22;
                    const y=(noise[(i*7)%64]+time*speed+i*.021)%1*height;
                    const x=((i*.618034+time*.12+y/height*.11)%1)*width;
                    ctx.moveTo(x,y);ctx.lineTo(x-2-layer*3,y+6+layer*7);
                }
                ctx.stroke();
            }
        }
        if(weather.effect==='storm'&&!reduceMotion){
            const pulse=time%11,light=Math.max(0,1-pulse/.58);
            if(light>0){
                const x=width*(.13+.67*noise[Math.floor(time/11)%64]);
                ctx.strokeStyle='rgba(207,225,250,'+light*.65+')';
                ctx.lineWidth=1.6;ctx.beginPath();ctx.moveTo(x,height*.04);
                for(let i=1;i<=8;i++)ctx.lineTo(x+(noise[(i*11)%64]-.5)*width*.045+i*2,height*(.04+.024*i));
                ctx.stroke();
            }
        }
        if(weather.effect==='fog'||weather.effect==='frost'){
            const fog=ctx.createLinearGradient(0,height*.37,0,height*.94);
            fog.addColorStop(0,'#bbcdd300');fog.addColorStop(.48,night?'#a5b8de38':'#e1e9db50');fog.addColorStop(1,'#b1c8d000');
            ctx.fillStyle=fog;ctx.fillRect(0,0,width,height);
        }
        if(weather.effect==='frost'){
            ctx.fillStyle='#f0f5ffc4';
            for(let i=0;i<65;i++){
                const px=((i*.61803+.022*Math.sin(time+i)+time*.009+1)%1)*width;
                const py=((i*.38197+time*(.075+.02*noise[i%64]))%1)*height;
                ctx.beginPath();ctx.arc(px,py,.7+1.2*noise[(i+11)%64],0,tau);ctx.fill();
            }
        }
        if(!reduceMotion&&sceneElement.classList.contains('fx-defend')){
            const target=enemiesLayer.querySelector('[data-enemy]');
            if(target){
                const arc=project([0,1,7.5]);
                ctx.strokeStyle='#d9fff5b0';ctx.shadowColor='#60e5d9';ctx.shadowBlur=8;ctx.lineWidth=1.6;
                ctx.beginPath();ctx.moveTo(cx,cy);
                for(let j=1;j<=8;j++){const q=j/8;ctx.lineTo(cx+(arc[0]-cx)*q+Math.sin(j*9+time*18)*5*Math.sin(q*Math.PI),cy+(arc[1]-cy)*q);}
                ctx.stroke();
            }
        }
        ctx.restore();
    }
    function draw(now) {
        width=canvas.clientWidth; height=canvas.clientHeight;
        if(!width||!height) return;
        const ratio=Math.min(devicePixelRatio||1,2.5,Math.sqrt(6500000/(width*height)));
        const w=Math.round(width*ratio),h=Math.round(height*ratio);
        if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
        ctx.setTransform(ratio,0,0,ratio,0,0);
        time=reduceMotion?0:now/1000;
        const isNight=sceneElement.classList.contains('is-night')||sceneElement.classList.contains('is-defeat');
        if(isNight!==wasNight) {
            skyGoal+=Math.PI;
            wasNight=isNight;
        }
        const dt=Math.max(0,now-(lastSkyTime??now));
        lastSkyTime=now;
        skyAngle=reduceMotion?skyGoal:skyAngle+(skyGoal-skyAngle)*(1-Math.exp(-dt/950));
        const altitude=Math.sin(skyAngle);
        night=Math.max(0,Math.min(1,.5-altitude*.68));
        warmth=Math.pow(Math.max(0,1-Math.abs(altitude)),1.3);
        const dusk=light=>hex(blend(blend(light[0],light[1],night),light[2],warmth));
        const openHeight=Math.max(height*.52,height-(dock?.offsetHeight || 0)-24);
        // Reserve space for the near bank above the action panel on wide screens.
        scale=Math.min(width/38.5,openHeight/26.8);
        originY=Math.min(openHeight*.48-.45*ISLAND_LIFT*scale,
            openHeight*1.012-(15.6+.91*ISLAND_LIFT)*scale);
        constrainPan();
        const pivot=Math.min(openHeight*.55,originY+scale*3);
        originY=pivot+(originY-pivot)*zoom+panY;
        scale*=zoom;
        ctx.clearRect(0,0,width,height);
        if(!gpu){
        const sky=ctx.createLinearGradient(0,0,0,height);
        sky.addColorStop(0,dusk([0x536f9e,0x131735,0x745e88]));
        sky.addColorStop(.50,dusk([0xf4c9aa,0x544775,0xffac79]));
        sky.addColorStop(1,dusk([0xaaa9b5,0x393755,0xc19091]));
        ctx.fillStyle=sky;ctx.fillRect(0,0,width,height);
        ctx.globalAlpha=night;
        for(const [x,y,r] of stars){ctx.fillStyle='#d5d8ee';ctx.fillRect(x*width,y*height,r,r);}
        ctx.globalAlpha=1;
        for(const moon of [false,true]) {
            const angle=skyAngle+(moon?Math.PI:0), above=Math.sin(angle);
            if(above<-.15) continue;
            const sx=width*(.5-.43*Math.cos(angle)),sy=height*(.39-.27*above);
            const halo=ctx.createRadialGradient(sx,sy,0,sx,sy,height*.24);
            halo.addColorStop(0,moon?'#d7e1ff80':'#ffd4a3b0');halo.addColorStop(1,'#ffdeae00');
            ctx.fillStyle=halo;ctx.fillRect(0,0,width,height);
            ctx.fillStyle=moon?'#e1e4ff':'#ffe3b4';
            ctx.beginPath();ctx.arc(sx,sy,height*(moon?.031:.044),0,tau);ctx.fill();
        }
        drawClouds();
        }
        faces.length=0;
        const [mistX,mistY] = world();
        const weather=weatherTypes[plannedWave.weather];
        if(gpu) gpu.render(faces,{w,h,width,height,scale,origin:originY,panX,time,night,warmth,valleyFloor,wet:weather.cover});
        else {
        faces.sort((a,b)=>a.depth-b.depth);
        for(const {vertices,fill,alpha} of faces){
            ctx.globalAlpha=alpha;
            ctx.beginPath();vertices.forEach((v,i)=>{const [x,y]=project(v);if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y);});
            ctx.closePath();ctx.fillStyle=fill;ctx.fill();
        }
        }
        ctx.globalAlpha=1;
        const mistRadius = scale*1.5;
        const mist = ctx.createRadialGradient(mistX,mistY,0,mistX,mistY,mistRadius);
        mist.addColorStop(0,hex(blend(0xedfafe,0xa9d1ea,night))+'b5');
        mist.addColorStop(1,'#e2f5ff00');
        ctx.fillStyle=mist;
        ctx.fillRect(mistX-mistRadius,mistY-mistRadius,mistRadius*2,mistRadius*2);
        const [cx,cy]=project([0,3.6,0]);
        const glow=ctx.createRadialGradient(cx,cy,0,cx,cy,scale*2.4);
        glow.addColorStop(0,'#8af9ef55');glow.addColorStop(1,'#88edff00');ctx.fillStyle=glow;ctx.fillRect(cx-scale*2.4,cy-scale*2.4,scale*4.8,scale*4.8);

        atmosphere(weather, cx, cy);
    }
    sceneElement.classList.add('has-3d');
    let last=-Infinity;
    function frame(now){
        if(!document.hidden && now-last>=(reduceMotion?180:gpu?16:33)){draw(now);last=now;}
        requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
})();
