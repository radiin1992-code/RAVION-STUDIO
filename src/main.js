import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

const host=document.querySelector('#viewport'),toastEl=document.querySelector('#toast'),status=document.querySelector('#status');
const scene=new THREE.Scene();scene.background=new THREE.Color(0x171c28);
const camera=new THREE.PerspectiveCamera(48,1,.1,1000);camera.position.set(7,6,9);
const renderer=new THREE.WebGLRenderer({antialias:true,alpha:false});renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.15;host.appendChild(renderer.domElement);
const orbit=new OrbitControls(camera,renderer.domElement);orbit.enableDamping=true;orbit.target.set(0,1,0);
scene.add(new THREE.HemisphereLight(0xc9d8ff,0x293044,2));
const key=new THREE.DirectionalLight(0xffffff,3);key.position.set(5,9,6);scene.add(key);
const fill=new THREE.DirectionalLight(0x8c7bff,1.3);fill.position.set(-6,4,-5);scene.add(fill);
const grid=new THREE.GridHelper(30,30,0x58627a,0x30394b);scene.add(grid);
const floor=new THREE.Mesh(new THREE.PlaneGeometry(200,200),new THREE.MeshStandardMaterial({color:0x171d29,roughness:.9}));floor.rotation.x=-Math.PI/2;floor.position.y=-.015;scene.add(floor);
const objects=[];let selected=null,tool='select';
const transform=new TransformControls(camera,renderer.domElement);transform.addEventListener('dragging-changed',e=>orbit.enabled=!e.value);transform.addEventListener('objectChange',syncProps);scene.add(transform);
function toast(t){toastEl.textContent=t;toastEl.classList.add('show');setTimeout(()=>toastEl.classList.remove('show'),1900)}
function resize(){const w=host.clientWidth,h=host.clientHeight;camera.aspect=w/h;camera.updateProjectionMatrix();renderer.setSize(w,h)}
new ResizeObserver(resize).observe(host);resize();
function addMesh(type='Box'){let geo;switch(type){case'Sphere':geo=new THREE.SphereGeometry(.8,40,28);break;case'Cylinder':geo=new THREE.CylinderGeometry(.65,.65,1.5,32);break;case'Torus':geo=new THREE.TorusGeometry(.65,.22,18,64);break;default:geo=new THREE.BoxGeometry(1.5,1.5,1.5)}
const mat=new THREE.MeshStandardMaterial({color:new THREE.Color().setHSL(Math.random()*.75+.1,.55,.57),metalness:.18,roughness:.38});const mesh=new THREE.Mesh(geo,mat);mesh.name=type+'_'+(objects.length+1);mesh.position.set((Math.random()-.5)*2,.8,(Math.random()-.5)*2);mesh.castShadow=true;mesh.receiveShadow=true;scene.add(mesh);objects.push(mesh);select(mesh);status.textContent=objects.length+' objects';toast(type+' added');return mesh}
function select(obj){selected=obj;transform.detach();if(obj){document.querySelector('#selectionName').textContent=obj.name; if(tool!=='select')transform.attach(obj);syncProps()}else document.querySelector('#selectionName').textContent='No object selected'}
function syncProps(){if(!selected)return;for(const a of ['x','y','z']){const el=document.querySelector('#p'+a);el.value=selected.position[a];document.querySelector('#p'+a+'v').textContent=selected.position[a].toFixed(1)}}
for(const a of ['x','y','z'])document.querySelector('#p'+a).addEventListener('input',e=>{if(selected){selected.position[a]=+e.target.value;syncProps()}});
document.querySelectorAll('[data-tool]').forEach(b=>b.onclick=()=>{tool=b.dataset.tool;document.querySelectorAll('[data-tool]').forEach(x=>x.classList.toggle('active',x===b));transform.setMode(tool==='move'?'translate':tool==='rotate'?'rotate':tool==='scale'?'scale':'translate');if(selected){if(tool==='select')transform.detach();else transform.attach(selected)}});
const ray=new THREE.Raycaster(),pointer=new THREE.Vector2();renderer.domElement.addEventListener('pointerdown',e=>{if(transform.dragging)return;const r=renderer.domElement.getBoundingClientRect();pointer.set((e.clientX-r.left)/r.width*2-1,-((e.clientY-r.top)/r.height)*2+1);ray.setFromCamera(pointer,camera);const hits=ray.intersectObjects(objects,false);if(hits.length)select(hits[0].object);});
document.querySelector('#addBtn').onclick=()=>addMesh('Box');document.querySelector('#cubeBtn').onclick=()=>addMesh('Box');document.querySelector('#sphereBtn').onclick=()=>addMesh('Sphere');document.querySelector('#cylinderBtn').onclick=()=>addMesh('Cylinder');document.querySelector('#torusBtn').onclick=()=>addMesh('Torus');
document.querySelector('#lightBtn').onclick=()=>{const l=new THREE.PointLight(0xffffff,35,20);l.position.set(2,4,2);l.name='PointLight_'+scene.children.filter(x=>x.isPointLight).length;scene.add(l);toast('Point light added')};
document.querySelector('#gridBtn').onclick=e=>{grid.visible=!grid.visible;e.target.textContent='Grid: '+(grid.visible?'ON':'OFF')};document.querySelector('#cameraBtn').onclick=()=>{camera.position.set(7,6,9);orbit.target.set(0,1,0);orbit.update()};
document.querySelector('#newBtn').onclick=()=>{objects.slice().forEach(o=>scene.remove(o));objects.length=0;select(null);status.textContent='New scene';toast('New scene created')};
document.querySelector('#sceneBtn').onclick=()=>toast(objects.length+' mesh objects in scene');
document.querySelector('#saveBtn').onclick=()=>{const data={version:1,name:'Ravion Scene',objects:objects.map(o=>({name:o.name,type:o.geometry.type,position:o.position.toArray(),rotation:o.rotation.toArray(),scale:o.scale.toArray(),color:'#'+o.material.color.getHexString()}))};const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));a.download='ravion-scene.json';a.click();URL.revokeObjectURL(a.href);toast('Scene JSON saved')};
const modal=document.querySelector('#modal');document.querySelector('#exportBtn').onclick=()=>modal.classList.add('open');document.querySelector('#closeModal').onclick=()=>modal.classList.remove('open');
document.querySelector('#glbBtn').onclick=()=>{new GLTFExporter().parse(scene,result=>{const blob=new Blob([result],{type:'model/gltf-binary'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='ravion-model.glb';a.click();URL.revokeObjectURL(url);toast('GLB export complete')},err=>toast('Export failed: '+err),{binary:true,onlyVisible:true});modal.classList.remove('open')};
addMesh('Box');
function animate(){requestAnimationFrame(animate);orbit.update();renderer.render(scene,camera)}animate();
