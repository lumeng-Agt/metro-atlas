import {describe,it,expect,vi,beforeAll} from 'vitest';
import {blank,setEngineering} from '../src/engine';
vi.stubGlobal('window',{});vi.stubGlobal('localStorage',{getItem:()=>null,setItem:()=>{}});vi.useFakeTimers();
const {useStore}=await import('../src/store');
describe('蓝图命令回归',()=>{
 it('撤销刚创建的线路后，失效建造工具必须退出',()=>{useStore.setState({blueprint:blank(),past:[],future:[],tool:'select',activeLine:null});useStore.getState().newLine();expect(useStore.getState().tool).toBe('build');useStore.getState().undo();expect(useStore.getState().blueprint.lines).toHaveLength(0);expect(useStore.getState().activeLine).toBeNull();expect(useStore.getState().tool).toBe('select');useStore.getState().redo();expect(useStore.getState().blueprint.lines).toHaveLength(1);});
 it('错误导入保持蓝图与撤销历史完整',()=>{const before=useStore.getState().blueprint,past=useStore.getState().past;expect(()=>useStore.getState().load({version:2})).toThrow();expect(useStore.getState().blueprint).toBe(before);expect(useStore.getState().past).toBe(past);});
 it('连续建站撤销和重做恢复全部站体数据',()=>{setEngineering({buildings:[],land:[[[[113.6,22.4],[114.7,22.4],[114.7,23],[113.6,23],[113.6,22.4]]]],roads:[],hills:[]});useStore.setState({blueprint:blank(),past:[],future:[]});useStore.getState().newLine();useStore.getState().addStation([114.04,22.55]);useStore.getState().addStation([114.05,22.55]);const second=useStore.getState().blueprint.lines[0].stations[1];useStore.getState().undo();expect(useStore.getState().blueprint.lines[0].stations).toHaveLength(1);useStore.getState().redo();expect(useStore.getState().blueprint.lines[0].stations[1]).toEqual(second);});
});
