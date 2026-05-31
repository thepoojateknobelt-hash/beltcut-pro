
import React, { useState, useEffect, useMemo } from 'react';
import { 
  Package, Layers, Scissors, History, AlertTriangle, Plus, Trash2, 
  ChevronRight, ChevronLeft, TrendingDown, Info, CheckCircle2, 
  RotateCcw, MousePointer2, Wand2, BarChart3, ShieldAlert, XCircle,
  Loader2, RefreshCw, Save, Settings2, Warehouse, User
} from 'lucide-react';
import { 
  saveRoll, updateRoll, deleteRoll, saveCut, fetchRolls, OperationType 
} from './services/firebase';
import { Roll, Cut, Order, OptimizationCandidate, Unit } from './types';
import { 
  DEFAULT_ROLL_WIDTH, DEFAULT_ROLL_LENGTH, MATERIAL_TYPES, 
  CUT_COLORS, REORDER_THRESHOLD_SQM 
} from './constants';
import { findGlobalBestPlacement } from './services/optimizationEngine';
import RollVisualizer from './components/RollVisualizer';
import StatsCard from './components/StatsCard';

const CONVERSIONS: Record<Unit, number> = {
  'm': 1,
  'cm': 100,
  'mm': 1000,
  'ft': 3.28084,
  'in': 39.3701
};

const App: React.FC = () => {
  const [currentUnit, setCurrentUnit] = useState<Unit>('m');
  const [rolls, setRolls] = useState<Roll[]>([]);

  const [activeTab, setActiveTab] = useState<'dashboard' | 'cutting' | 'stock'>('dashboard');
  const [cuttingMode, setCuttingMode] = useState<'auto' | 'manual'>('auto');
  const [isSyncing, setIsSyncing] = useState(true);
  const [showAddRollForm, setShowAddRollForm] = useState(false);

  // Sync with local database REST API
  const loadRollsData = async () => {
    try {
      const rollsData = await fetchRolls();
      if (rollsData) {
        setRolls(rollsData);
      }
    } catch (err) {
      console.error("Failed to load rolls:", err);
    } finally {
      setIsSyncing(false);
    }
  };

  useEffect(() => {
    setIsSyncing(true);
    loadRollsData();
    // Set up a polling interval for visual updates every 15 seconds
    const interval = setInterval(loadRollsData, 15000);
    return () => clearInterval(interval);
  }, []);
  
  const [selectedOrder, setSelectedOrder] = useState<Order>({
    id: `O-${Math.floor(Math.random() * 1000)}`,
    customerName: '',
    requiredWidth: 1.5,
    requiredLength: 20,
    quantity: 1,
    materialType: MATERIAL_TYPES[0],
    date: new Date().toISOString(),
    isInventoryCut: false
  });

  const [newRoll, setNewRoll] = useState({
    id: `R-${rolls.length + 101}`,
    materialType: MATERIAL_TYPES[0],
    fullWidth: 4,
    fullLength: 115
  });

  const [optimizationResults, setOptimizationResults] = useState<OptimizationCandidate[]>([]);
  const [currentOptionIndex, setCurrentOptionIndex] = useState(0);
  const [manualPlacement, setManualPlacement] = useState<{ rollId: string; placement: { x: number; y: number } } | null>(null);

  const stats = useMemo(() => {
    const total = rolls.reduce((acc, r) => acc + r.totalSqm, 0);
    const used = rolls.reduce((acc, r) => acc + r.cuts.reduce((sum, c) => sum + (c.width * c.length), 0), 0);
    
    let calculatedWaste = 0;
    rolls.forEach(r => {
      if (r.remainingSqm < r.totalSqm * 0.1) calculatedWaste += r.remainingSqm;
      else calculatedWaste += used * 0.02; 
    });

    const factor = currentUnit === 'm' ? 1 : (CONVERSIONS[currentUnit] * CONVERSIONS[currentUnit]);

    return {
      totalAvailable: (total - used) * factor,
      efficiency: total > 0 ? (((used - calculatedWaste) / total) * 100).toFixed(1) : 0,
      activeRolls: rolls.length,
      totalWastage: calculatedWaste * factor
    };
  }, [rolls, currentUnit]);

  const currentResult = cuttingMode === 'auto' ? (optimizationResults[currentOptionIndex] || null) : manualPlacement;

  useEffect(() => {
    if (currentResult && (currentResult as any).rollId) {
      const element = document.getElementById(`roll-visualizer-${(currentResult as any).rollId}`);
      if (element) {
        element.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  }, [currentResult]);

  const toMeters = (val: number) => val / CONVERSIONS[currentUnit];
  const fromMeters = (val: number) => val * CONVERSIONS[currentUnit];

  const handleCalculateBestFit = () => {
    if (!selectedOrder.isInventoryCut && !selectedOrder.customerName.trim()) {
      alert("Party Name is compulsory for client orders.");
      return;
    }
    const results = findGlobalBestPlacement(rolls, selectedOrder);
    setOptimizationResults(results);
    setCurrentOptionIndex(0);
    setCuttingMode('auto');
    if (results.length === 0) {
      alert("No suitable placement found in existing inventory remnants. Try adding a new roll.");
    }
  };

  const handleExecuteCut = async () => {
    if (!currentResult) return;
    if (!selectedOrder.isInventoryCut && !selectedOrder.customerName.trim()) {
      alert("Party Name is compulsory.");
      return;
    }

    setIsSyncing(true);
    const { rollId, placement } = currentResult as any;
    const newCut: Cut = {
      id: `C-${Date.now()}`,
      orderId: selectedOrder.id,
      customerName: selectedOrder.isInventoryCut ? 'INTERNAL STOCK' : selectedOrder.customerName,
      width: selectedOrder.requiredWidth,
      length: selectedOrder.requiredLength,
      x: placement.x,
      y: placement.y,
      status: 'completed',
      color: selectedOrder.isInventoryCut ? '#1e293b' : CUT_COLORS[Math.floor(Math.random() * CUT_COLORS.length)],
      isInventoryCut: selectedOrder.isInventoryCut
    };

    const targetRoll = rolls.find(r => r.id === rollId);
    if (targetRoll) {
      try {
        // 1. Update the remaining area in the main roll
        await updateRoll(rollId, {
          remainingSqm: targetRoll.remainingSqm - (newCut.width * newCut.length)
        });
        // 2. Save the new cut in the database
        await saveCut(rollId, newCut);
        // 3. Reload rolls data
        await loadRollsData();
      } catch (err) {
        console.error("Error executing cut:", err);
        alert("Failed to execute cut. Please try again.");
      }
    }

    setOptimizationResults([]);
    setCurrentOptionIndex(0);
    setManualPlacement(null);
    setSelectedOrder({
      ...selectedOrder,
      id: `O-${Math.floor(Math.random() * 1000)}`,
      customerName: '',
      isInventoryCut: false
    });
    setIsSyncing(false);
  };

  const handleAddRoll = async () => {
    setIsSyncing(true);
    const newRollEntry: Roll = {
      id: newRoll.id,
      materialType: newRoll.materialType,
      fullWidth: newRoll.fullWidth,
      fullLength: newRoll.fullLength,
      totalSqm: newRoll.fullWidth * newRoll.fullLength,
      remainingSqm: newRoll.fullWidth * newRoll.fullLength,
      isArchived: false,
      cuts: []
    };
    
    try {
      await saveRoll(newRollEntry);
      await loadRollsData();
    } catch (err) {
      console.error("Error adding roll:", err);
      alert("Failed to add roll. Please try again.");
    }
    
    setShowAddRollForm(false);
    setNewRoll({
      id: `R-${rolls.length + 102}`,
      materialType: MATERIAL_TYPES[0],
      fullWidth: 4,
      fullLength: 115
    });
    setIsSyncing(false);
  };

  const handleDeleteRoll = async (rollId: string) => {
    if (window.confirm("Are you sure you want to delete this roll?")) {
      setIsSyncing(true);
      try {
        await deleteRoll(rollId);
        await loadRollsData();
      } catch (err) {
        console.error("Error deleting roll:", err);
        alert("Failed to delete roll. Please try again.");
      }
      setIsSyncing(false);
    }
  };

  const areaUnit = currentUnit === 'm' ? 'm²' : `${currentUnit}²`;

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-slate-100 text-slate-900">
      <aside className="w-full md:w-64 bg-slate-900 text-slate-300 flex flex-col sticky top-0 h-auto md:h-screen z-20 shadow-2xl">
        <div className="p-6 border-b border-slate-800">
          <h1 className="text-xl font-black text-white flex items-center gap-2 italic">
            <RotateCcw className="text-blue-400 animate-spin-slow" />
            BELTCUT <span className="text-[10px] bg-blue-500 px-1 rounded not-italic font-bold">PRO</span>
          </h1>
        </div>
        
        <nav className="flex-1 p-4 space-y-2">
          {[
            { id: 'dashboard', label: 'Dashboard', icon: BarChart3 },
            { id: 'cutting', label: 'Cutting System', icon: Scissors },
            { id: 'stock', label: 'Inventory', icon: Package },
          ].map((tab) => (
            <button key={tab.id} onClick={() => setActiveTab(tab.id as any)} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all font-bold ${activeTab === tab.id ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/20' : 'hover:bg-slate-800'}`}>
              <tab.icon size={20} />
              {tab.label}
            </button>
          ))}
        </nav>

        <div className="p-4 bg-slate-800/20 m-4 rounded-2xl border border-slate-700">
          <div className="flex items-center justify-between mb-4">
            <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Global Unit</p>
            <Settings2 size={12} className="text-slate-500" />
          </div>
          <div className="grid grid-cols-5 gap-1 bg-slate-900 p-1 rounded-xl border border-slate-700">
            {(['m', 'cm', 'mm', 'ft', 'in'] as Unit[]).map(u => (
              <button key={u} onClick={() => setCurrentUnit(u)} className={`py-1 rounded-lg text-[9px] font-black transition-all ${currentUnit === u ? 'bg-blue-600 text-white' : 'hover:text-white'}`}>{u.toUpperCase()}</button>
            ))}
          </div>
        </div>
      </aside>

      <main className="flex-1 p-6 md:p-10 overflow-y-auto relative">
        {isSyncing && (
          <div className="absolute inset-0 bg-white/50 backdrop-blur-[2px] z-50 flex items-center justify-center">
            <div className="bg-slate-900 text-white px-6 py-4 rounded-2xl shadow-2xl flex items-center gap-3">
              <Loader2 className="animate-spin text-blue-400" />
              <span className="font-black text-xs uppercase tracking-widest">Syncing with Database...</span>
            </div>
          </div>
        )}
        <header className="mb-10 flex justify-between items-end">
          <div>
            <h2 className="text-4xl font-black text-slate-800 tracking-tight uppercase italic">{activeTab}</h2>
            <div className="h-1 w-20 bg-blue-600 mt-2 rounded-full" />
          </div>
        </header>

        {activeTab === 'dashboard' && (
          <div className="space-y-10">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
              <StatsCard label={`Available`} value={`${stats.totalAvailable.toFixed(1)} ${areaUnit}`} icon={<Package size={24} />} color="bg-blue-500" />
              <StatsCard label="Efficiency" value={`${stats.efficiency}%`} icon={<TrendingDown size={24} />} color="bg-emerald-500" />
              <StatsCard label="Active Stock" value={stats.activeRolls} icon={<Layers size={24} />} color="bg-violet-500" />
              <StatsCard label={`Est. Waste`} value={`${stats.totalWastage.toFixed(1)} ${areaUnit}`} icon={<AlertTriangle size={24} />} color="bg-amber-500" />
            </div>
            {rolls.map(roll => <RollVisualizer key={roll.id} roll={roll} unit={currentUnit} />)}
          </div>
        )}

        {activeTab === 'cutting' && (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-10">
            <div className="xl:col-span-4 space-y-6">
              <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-2xl">
                <div className="space-y-6">
                  <div className="flex items-center justify-between">
                     <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Cut Purpose</label>
                     <div className="flex items-center gap-2">
                        <button onClick={() => setSelectedOrder({...selectedOrder, isInventoryCut: false})} className={`px-3 py-1 rounded-lg text-[10px] font-black transition-all ${!selectedOrder.isInventoryCut ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-400'}`}>CLIENT</button>
                        <button onClick={() => setSelectedOrder({...selectedOrder, isInventoryCut: true})} className={`px-3 py-1 rounded-lg text-[10px] font-black transition-all ${selectedOrder.isInventoryCut ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-400'}`}>INVENTORY</button>
                     </div>
                  </div>

                  {!selectedOrder.isInventoryCut && (
                    <div className="space-y-1">
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1">
                        <User size={12}/> Party Name <span className="text-red-500">*</span>
                      </label>
                      <input type="text" value={selectedOrder.customerName} onChange={(e) => setSelectedOrder({...selectedOrder, customerName: e.target.value})} placeholder="Enter Customer Name" className="w-full px-5 py-4 border-2 border-slate-100 rounded-2xl focus:border-blue-500 outline-none font-bold" />
                    </div>
                  )}

                  {selectedOrder.isInventoryCut && (
                    <div className="p-4 bg-slate-900 rounded-2xl flex items-center gap-3 text-white">
                      <Warehouse size={20} className="text-blue-400"/>
                      <div>
                        <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Inventory Stocking</p>
                        <p className="text-sm font-bold">Cutting for common size stock</p>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Width ({currentUnit})</label>
                      <input type="number" step="0.01" value={fromMeters(selectedOrder.requiredWidth)} onChange={(e) => setSelectedOrder({...selectedOrder, requiredWidth: toMeters(parseFloat(e.target.value))})} className="w-full px-5 py-4 border-2 border-slate-100 rounded-2xl focus:border-blue-500 font-bold text-xl" />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Length ({currentUnit})</label>
                      <input type="number" step="0.01" value={fromMeters(selectedOrder.requiredLength)} onChange={(e) => setSelectedOrder({...selectedOrder, requiredLength: toMeters(parseFloat(e.target.value))})} className="w-full px-5 py-4 border-2 border-slate-100 rounded-2xl focus:border-blue-500 font-bold text-xl" />
                    </div>
                  </div>

                  <button onClick={handleCalculateBestFit} className="w-full bg-blue-600 text-white font-black py-4 rounded-2xl hover:bg-blue-700 transition shadow-xl flex items-center justify-center gap-2">
                    <Wand2 size={18}/> FIND BEST PIECE
                  </button>
                  <button onClick={() => { setCuttingMode(prev => prev === 'manual' ? 'auto' : 'manual'); }} className="w-full bg-slate-100 text-slate-600 font-black py-4 rounded-2xl hover:bg-slate-200 transition text-sm">
                    {cuttingMode === 'manual' ? 'EXIT MANUAL' : 'MANUAL PLACEMENT'}
                  </button>
                </div>
              </div>

              {currentResult && (
                <div className="bg-slate-900 text-white p-8 rounded-3xl shadow-2xl animate-in slide-in-from-bottom-5">
                   <div className="mb-6 flex justify-between items-center">
                     <h4 className="font-black text-xl text-blue-400 italic uppercase">Placement Found</h4>
                     {optimizationResults.length > 1 && cuttingMode === 'auto' && (
                       <div className="flex gap-2">
                         <button onClick={() => setCurrentOptionIndex(prev => (prev - 1 + optimizationResults.length) % optimizationResults.length)} className="p-2 bg-slate-800 rounded-lg"><ChevronLeft size={16}/></button>
                         <button onClick={() => setCurrentOptionIndex(prev => (prev + 1) % optimizationResults.length)} className="p-2 bg-slate-800 rounded-lg"><ChevronRight size={16}/></button>
                       </div>
                     )}
                   </div>
                   <div className="space-y-4 mb-8">
                     <div className="flex justify-between border-b border-slate-800 pb-2"><span className="text-slate-500 text-xs font-bold uppercase">Roll ID</span><span className="font-bold text-white">{currentResult.rollId}</span></div>
                     <div className="flex justify-between"><span className="text-slate-500 text-xs font-bold uppercase">Match Type</span><span className="font-bold text-emerald-400">{(currentResult as any).reason}</span></div>
                   </div>
                   <button onClick={handleExecuteCut} className="w-full bg-emerald-600 text-white font-black py-5 rounded-xl hover:bg-emerald-500 transition shadow-lg active:scale-95">
                     EXECUTE CUT
                   </button>
                </div>
              )}
            </div>

            <div className="xl:col-span-8 space-y-8">
              <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-sm min-h-[600px]">
                <h3 className="text-xl font-black mb-8 text-slate-800 flex items-center gap-2 italic uppercase">
                  <Info size={24} className="text-blue-500" /> Remnant Matching Visualization
                </h3>
                <div className="space-y-12">
                  {rolls.filter(r => r.materialType === selectedOrder.materialType).map(roll => (
                    <RollVisualizer 
                      key={roll.id} 
                      roll={roll} 
                      unit={currentUnit}
                      manualMode={cuttingMode === 'manual'}
                      manualDimensions={{ width: selectedOrder.requiredWidth, length: selectedOrder.requiredLength }}
                      onManualPlacementChange={(pos) => setManualPlacement(pos ? { rollId: roll.id, placement: pos } : null)}
                      suggestedPlacement={(cuttingMode === 'auto' && currentResult?.rollId === roll.id) ? { ...(currentResult as any).placement, width: selectedOrder.requiredWidth, length: selectedOrder.requiredLength } : null}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'stock' && (
          <div className="space-y-8">
            <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-xl flex justify-between items-center">
               <h3 className="text-2xl font-black text-slate-800 uppercase italic">Stock Registry</h3>
               <button onClick={() => setShowAddRollForm(!showAddRollForm)} className="px-6 py-4 bg-blue-600 text-white rounded-2xl font-black text-xs hover:bg-blue-500 transition flex items-center gap-2">
                 <Plus size={16}/> ADD MASTER ROLL
               </button>
            </div>
            {showAddRollForm && (
               <div className="bg-white p-8 rounded-3xl border-2 border-blue-500 shadow-2xl">
                  <div className="grid grid-cols-1 md:grid-cols-5 gap-6">
                    <input type="text" value={newRoll.id} onChange={(e) => setNewRoll({...newRoll, id: e.target.value})} placeholder="Roll ID" className="px-5 py-4 border-2 rounded-2xl font-bold" />
                    <select value={newRoll.materialType} onChange={(e) => setNewRoll({...newRoll, materialType: e.target.value})} className="px-5 py-4 border-2 rounded-2xl font-bold">
                      {MATERIAL_TYPES.map(type => <option key={type} value={type}>{type}</option>)}
                    </select>
                    <input type="number" value={fromMeters(newRoll.fullWidth)} onChange={(e) => setNewRoll({...newRoll, fullWidth: toMeters(parseFloat(e.target.value))})} placeholder={`Width (${currentUnit})`} className="px-5 py-4 border-2 rounded-2xl font-bold" />
                    <input type="number" value={fromMeters(newRoll.fullLength)} onChange={(e) => setNewRoll({...newRoll, fullLength: toMeters(parseFloat(e.target.value))})} placeholder={`Length (${currentUnit})`} className="px-5 py-4 border-2 rounded-2xl font-bold" />
                    <button onClick={handleAddRoll} className="bg-emerald-600 text-white font-black py-4 rounded-2xl">SAVE</button>
                  </div>
               </div>
            )}
            <div className="bg-white rounded-3xl border border-slate-200 shadow-xl overflow-hidden">
               <table className="w-full text-left">
                 <thead className="bg-slate-50">
                   <tr>
                     <th className="px-8 py-6 text-[10px] font-black text-slate-400 uppercase tracking-widest">ID / Specification</th>
                     <th className="px-8 py-6 text-[10px] font-black text-slate-400 uppercase tracking-widest">Master Size</th>
                     <th className="px-8 py-6 text-[10px] font-black text-slate-400 uppercase tracking-widest">Stock Level</th>
                    <th className="px-8 py-6 text-[10px] font-black text-slate-400 uppercase tracking-widest text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {rolls.map(roll => (
                    <tr key={roll.id} className="hover:bg-slate-50 transition-colors">
                      <td className="px-8 py-6">
                         <span className="font-black text-blue-600">{roll.id}</span>
                         <span className="text-[10px] text-slate-400 font-bold block">{roll.materialType}</span>
                      </td>
                      <td className="px-8 py-6 font-bold">{fromMeters(roll.fullLength).toFixed(1)}{currentUnit} x {fromMeters(roll.fullWidth).toFixed(1)}{currentUnit}</td>
                      <td className="px-8 py-6">
                         <div className="w-48 h-2 bg-slate-100 rounded-full overflow-hidden">
                           <div className="h-full bg-emerald-500 transition-all" style={{ width: `${(roll.remainingSqm / roll.totalSqm) * 100}%` }} />
                         </div>
                      </td>
                      <td className="px-8 py-6 text-right">
                        <button 
                          onClick={() => handleDeleteRoll(roll.id)}
                          className="p-2 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-all"
                          title="Delete Roll"
                        >
                          <Trash2 size={18} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
               </table>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};

export default App;
