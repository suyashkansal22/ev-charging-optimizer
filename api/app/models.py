from typing import Annotated, Optional, List
from pydantic import BaseModel, Field


class Vehicle(BaseModel):
    vehicle_id: str
    vehicle_latitude: float
    vehicle_longitude: float
    current_battery_percent: float
    battery_capacity_kwh: float
    vehicle_max_charge_power_kw: float
    # RECOMMENDED (not in the base list): how full the car wants to be.
    # Defaults to 100 so the engine knows the job size. See README note.
    target_battery_percent: float = 100.0
    # fleet only
    vehicle_destination_lat: Optional[float] = None
    vehicle_destination_lng: Optional[float] = None
    vehicle_destination_deadline: Optional[str] = None


class Station(BaseModel):
    station_id: str
    station_latitude: float
    station_longitude: float
    transformer_id: str            # foreign key -> Transformer.transformer_id
    number_of_chargers: int
    available_chargers: int
    charger_power_kw: float
    queue_length: int
    estimated_wait_time: float     # minutes
    # OPTIONAL: power factor of the chargers' grid draw (modern chargers ~0.95-0.99).
    charger_power_factor: float = Field(0.98, gt=0, le=1)
    # OPTIONAL free chargers per time slot; absent = available_chargers in every slot.
    available_chargers_by_slot: Optional[List[Annotated[int, Field(ge=0)]]] = None


class Transformer(BaseModel):
    transformer_id: str
    transformer_capacity_kw: float
    current_transformer_load_kw: float
    # OPTIONAL electrical rating. With a kVA rating the engine limits apparent power
    # (what heats the transformer) instead of kW; absent -> the legacy kW rule.
    transformer_rating_kva: Optional[float] = Field(None, gt=0)
    baseline_power_factor: float = Field(0.90, gt=0, le=1)   # pf of the non-EV load
    # OPTIONAL per-slot thermal limit as a multiple of the kVA rating (IEC 60076-7 model;
    # e.g. 0.95 on a 46 C afternoon). Absent = 1.0. Shorter than the horizon -> last value.
    thermal_limit_pu_by_slot: Optional[List[Annotated[float, Field(ge=0)]]] = None
    # OPTIONAL baseline load per slot, kW (non-EV plus sessions already committed);
    # absent = current_transformer_load_kw in every slot.
    baseline_load_forecast_kw: Optional[List[float]] = None


class RouteInfo(BaseModel):
    """Traffic parameters for one (vehicle, station) pair (via maps API)."""
    vehicle_id: str
    station_id: str
    travel_distance_to_station: float       # km
    travel_time_to_station: float           # minutes
    # fleet only
    travel_distance_from_station_to_destination: Optional[float] = None
    travel_time_from_station_to_destination: Optional[float] = None


class Forecast(BaseModel):
    station_id: str
    current_price_per_kwh: float
    future_price_per_kwh: List[float]       # one entry per upcoming slot
    horizon_mins: int


class Assignment(BaseModel):
    vehicle_id: str
    station_id: str
    time_slot: int
    est_cost: float


class OptimizeResponse(BaseModel):
    assignments: List[Assignment]
